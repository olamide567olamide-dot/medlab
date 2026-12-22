const bcrypt = require('bcryptjs');
const {
  createToken,
  hashToken,
  encryptSecret,
  decryptSecret,
  createTotpSecret,
  verifyTotp
} = require('./crypto');

class HttpError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

class AuthService {
  constructor({ repository, emailService, config, bcryptRounds = 12 }) {
    this.repository = repository;
    this.emailService = emailService;
    this.config = config;
    this.bcryptRounds = bcryptRounds;
    this.dummyHash = bcrypt.hash('unify-medic-invalid-login-placeholder', bcryptRounds);
  }

  async deliverSafely(send, event) {
    try {
      await send();
    } catch (error) {
      console.error('Account email delivery failed.', {
        event,
        code: error.code || 'UNKNOWN'
      });
    }
  }

  async register(input) {
    const passwordHash = await bcrypt.hash(input.password, this.bcryptRounds);
    let user;

    try {
      user = await this.repository.createUser({
        name: input.name,
        email: input.email,
        passwordHash,
        profile: input
      });
    } catch (error) {
      if (error.code !== '23505') {
        throw error;
      }
      await this.deliverSafely(
        () => this.emailService.sendGenericNotice(input.email, 'registration'),
        'registration-notice'
      );
      return;
    }

    const token = createToken();
    const expiresAt = new Date(Date.now() + this.config.emailVerificationTtlMinutes * 60_000);
    await this.repository.addVerification(user.id, 'email', hashToken(token), expiresAt);
    await this.deliverSafely(
      () => this.emailService.sendVerification(user.email, user.name, token),
      'email-verification'
    );
  }

  async verifyEmail(token) {
    const result = await this.repository.consumeEmailVerification(hashToken(token));
    if (!result) {
      throw new HttpError(400, 'This verification link is invalid or has expired.');
    }
  }

  async requestEmailVerification(email) {
    const user = await this.repository.findUserByEmail(email);
    if (!user || user.account_status !== 'pending_verification') {
      await this.deliverSafely(
        () => this.emailService.sendGenericNotice(email, 'registration'),
        'verification-request-notice'
      );
      return;
    }

    const token = createToken();
    const expiresAt = new Date(Date.now() + this.config.emailVerificationTtlMinutes * 60_000);
    await this.repository.addVerification(user.id, 'email', hashToken(token), expiresAt);
    await this.deliverSafely(
      () => this.emailService.sendVerification(user.email, user.name, token),
      'email-verification'
    );
  }

  async requestPasswordReset(email) {
    const user = await this.repository.findUserByEmail(email);
    if (!user || user.account_status !== 'active') {
      await this.deliverSafely(
        () => this.emailService.sendGenericNotice(email, 'password-reset'),
        'password-reset-notice'
      );
      return;
    }

    const token = createToken();
    const expiresAt = new Date(Date.now() + this.config.passwordResetTtlMinutes * 60_000);
    await this.repository.addVerification(
      user.id,
      'password_reset',
      hashToken(token),
      expiresAt
    );
    await this.deliverSafely(
      () => this.emailService.sendPasswordReset(user.email, user.name, token),
      'password-reset'
    );
  }

  async resetPassword(token, password) {
    const passwordHash = await bcrypt.hash(password, this.bcryptRounds);
    const reset = await this.repository.consumePasswordReset(hashToken(token), passwordHash);
    if (!reset) {
      throw new HttpError(400, 'This reset link is invalid or has expired.');
    }
  }

  async login({ email, password, code, remember }) {
    const user = await this.repository.findUserByEmail(email);
    const hash = user?.password_hash || await this.dummyHash;
    const passwordMatches = await bcrypt.compare(password, hash);
    const isLocked = user?.locked_until && new Date(user.locked_until).getTime() > Date.now();

    if (!user || !passwordMatches || isLocked || user.account_status !== 'active'
      || !user.email_verified_at) {
      if (user && !isLocked) {
        await this.repository.recordFailedLogin(
          user.id,
          this.config.loginMaxAttempts,
          this.config.loginLockoutMinutes
        );
      }
      throw new HttpError(401, 'Unable to log in. Check your credentials, verification status, and two-factor code.');
    }

    if (user.totp_enabled) {
      if (!code) {
        throw new HttpError(401, 'A two-factor code is required.', { mfaRequired: true });
      }
      const encrypted = {
        ciphertext: user.totp_secret_ciphertext,
        iv: user.totp_secret_iv,
        tag: user.totp_secret_tag
      };
      const secret = decryptSecret(encrypted, this.config.encryptionKey);
      if (!verifyTotp(secret, code)) {
        await this.repository.recordFailedLogin(
          user.id,
          this.config.loginMaxAttempts,
          this.config.loginLockoutMinutes
        );
        throw new HttpError(401, 'Unable to log in. Check your credentials, verification status, and two-factor code.');
      }
    }

    await this.repository.clearFailedLogins(user.id);
    const token = createToken();
    const ttlDays = remember ? this.config.sessionTtlDays : Math.min(1, this.config.sessionTtlDays);
    const expiresAt = new Date(Date.now() + ttlDays * 86_400_000);
    await this.repository.createSession(user.id, hashToken(token), expiresAt);
    return { token, expiresAt, user: this.publicUser(user) };
  }

  async refresh(token) {
    if (!token) {
      throw new HttpError(401, 'A valid session is required.');
    }
    const nextToken = createToken();
    const expiresAt = new Date(Date.now() + this.config.sessionTtlDays * 86_400_000);
    const user = await this.repository.rotateSession(
      hashToken(token),
      hashToken(nextToken),
      expiresAt
    );
    if (!user) {
      throw new HttpError(401, 'A valid session is required.');
    }
    return { token: nextToken, expiresAt, user: this.publicUser(user) };
  }

  async logout(token) {
    if (token) {
      await this.repository.revokeSession(hashToken(token));
    }
  }

  async authenticate(token) {
    if (!token) {
      return null;
    }
    return this.repository.findSession(hashToken(token));
  }

  async getProfile(userId) {
    const profile = await this.repository.getProfile(userId);
    if (!profile) {
      throw new HttpError(404, 'Profile not found.');
    }
    return profile;
  }

  async updateProfile(userId, profile) {
    return this.repository.updateProfile(userId, profile);
  }

  async createVerificationRequest(userId, documentType, identifier) {
    const encrypted = encryptSecret(identifier, this.config.encryptionKey);
    const request = await this.repository.createVerificationRequest(
      userId,
      documentType,
      encrypted
    );
    if (!request) {
      throw new HttpError(409, 'A verification request is already pending.');
    }
    return request;
  }

  async listPendingVerificationRequests() {
    const requests = await this.repository.listPendingVerificationRequests();
    return requests.map((request) => ({
      id: request.id,
      userId: request.user_id,
      name: request.name,
      email: request.email,
      documentType: request.document_type,
      identifier: decryptSecret({
        ciphertext: request.identifier_ciphertext,
        iv: request.identifier_iv,
        tag: request.identifier_tag
      }, this.config.encryptionKey),
      status: request.status,
      submittedAt: request.submitted_at
    }));
  }

  async reviewVerificationRequest(id, adminId, status, decisionNote) {
    const result = await this.repository.reviewVerificationRequest(
      id,
      adminId,
      status,
      decisionNote
    );
    if (!result) {
      throw new HttpError(404, 'Pending verification request not found.');
    }
    return result;
  }

  async setupTotp(user) {
    const current = await this.repository.getTotpSecret(user.id);
    if (current?.totp_enabled) {
      throw new HttpError(409, 'Two-factor authentication is already enabled.');
    }
    const secret = createTotpSecret(user.email);
    const encrypted = encryptSecret(secret.base32, this.config.encryptionKey);
    await this.repository.saveTotpSecret(user.id, encrypted);
    return { secret: secret.base32, otpauthUrl: secret.otpauth_url };
  }

  async enableTotp(userId, code) {
    const encrypted = await this.repository.getTotpSecret(userId);
    if (!encrypted?.ciphertext) {
      throw new HttpError(400, 'Start two-factor setup before enabling it.');
    }
    const secret = decryptSecret(encrypted, this.config.encryptionKey);
    if (!verifyTotp(secret, code)) {
      throw new HttpError(400, 'The two-factor code is invalid.');
    }
    await this.repository.enableTotp(userId);
  }

  publicUser(user) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    };
  }
}

module.exports = { AuthService, HttpError };
