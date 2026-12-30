# CSS systems

The site has two independent CSS systems:

- **Site system:** `/site.min.css`, generated from `public/site.css`. It provides the landing-page/shared site styles, including consent controls and the low-data button.
- **App system:** `css/base.css` plus `css/app.css`, served from `public/css/`. Use both files together for app page layout, forms, navigation and components.

## Page map

| System | Pages |
| --- | --- |
| App only | `ai-use-policy.html`, `case-new.html`, `cookies.html`, `medical-disclaimer.html`, `practice.html`, `reasoning.html`, `tools.html`, `trust-and-safety.html` |
| Site only | `certificate.html`, `dashboard.html`, `disease_diagnosis_app front 3a.html`, `forgot-password.html`, `imedic_ai (1).html`, `index.html`, `login.html`, `public/profile.html`, `reset-password.html`, `results.html`, `signup.html`, `verify-email.html` |
| Mixed | `admin.html`, `code-of-conduct.html`, `community.html`, `contact.html`, `privacy.html`, `terms.html` |

Each page's `<head>` comment and `<body>` `data-style-system` identify its assigned system. App-only pages use a `.sys-app` body root and a `data-page` value. Mixed pages keep site-level JavaScript UI at the document body and place their app-owned static markup inside `.sys-app`.

## Adding a page

1. Choose one system. For site-only pages, link `/site.min.css`. For app-only pages, link both `css/base.css` and `css/app.css`.
2. Add the matching style-system comment in `<head>` and body marker.
3. Do not load both systems on a new page unless there is a concrete need. On a mixed page, keep app markup inside `.sys-app`; do not wrap the body-level site UI in that root.
4. Keep app selectors inside `.sys-app`. The app source uses `:where(.sys-app)` to scope selectors without increasing their specificity. App custom properties in `:root` remain globally named `--ink`, `--teal`, etc.; do not reuse those names for site tokens. The base stylesheet's `html` text-size-adjust reset and the mixed-page body bridge are intentionally document-level exceptions.
5. Prefer `.app-*` names for new app components and `.site-*` for new site components. Avoid unscoped element selectors such as `body`, `a`, `button`, and `input`; if one is needed for the shared document baseline, document why it applies outside a system root.
6. Edit `public/site.css`, not `public/site.min.css`. Run `npm run assets:minify` to regenerate the minified site stylesheet.

Mixed pages retain the app body's existing typography, colors and zero-margin baseline through the `body[data-style-system="mixed"]` bridge rule in `public/css/base.css`. Keep that rule limited to the mixed document root; app component rules still belong under `.sys-app`.
