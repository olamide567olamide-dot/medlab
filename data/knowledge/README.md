# Knowledge import files

Put source data files in this directory (subfolders are scanned too). Supported
formats are CSV, JSON, and `.xlsx`. Keep this directory limited to licensed
educational references; do not put patient records or identifiers here.

Each row must contain a `category` or use a category-named file/sheet:
`conditions`, `symptoms`, `lab_tests`, `medicines`, `guidelines`,
`nursing_content`, or `public_health_content`. Include a `title` or `name` and
one of `body`, `content`, `text`, `description`, or `summary`.

Recommended provenance fields:

| Field | Accepted aliases |
| --- | --- |
| `source` | `source_name` |
| `source_url` | `url` |
| `license` | `licence` |
| `date_retrieved` | `retrieved_at`, `retrieval_date` |
| `reviewed_at` | `review_date`, `date_reviewed` |
| `evidence_level` | — |
| `reviewer` | — |
| `version` | — |
| `status` | `draft`, `review`, `published`, or `archived` |
| `discipline` | `disciplines` |
| `country_region` | `country`, `country_regions`, `region` |

Also accepted are `external_id`/`id`, `locale`/`language`, plus category-specific
columns. Source URLs must use HTTPS. Records marked `published` but missing
source, URL, licence, version, retrieval date, evidence level, reviewer, or
review date are demoted to `review`, and are excluded from retrieval until the
metadata is complete.

Run `npm run knowledge:import` to import files. Use `npm run knowledge:reingest`
to force passage and embedding regeneration. For a database source, create a
view/table with the same row contract and run
`npm run knowledge:import -- --source=database`; set
`KNOWLEDGE_SOURCE_DATABASE_URL`, `KNOWLEDGE_SOURCE_SCHEMA`, and
`KNOWLEDGE_SOURCE_TABLE` in `.env` as needed. If the source URL is omitted, the
importer reads from `DATABASE_URL`.

`npm run knowledge:report` lists records missing provenance, retrieval dates,
or review metadata. No source dataset is bundled; only reviewed, appropriately
licensed source material should be published for AI retrieval.
