# Ura Design Website

A multilingual website built with **Astro 7** (SSR) and **Directus CMS**, featuring Redis caching, PostgreSQL database, and Docker deployment.

## Tech Stack

| Component | Technology                |
| --------- | ------------------------- |
| Frontend  | Astro 7.5.2 (SSR mode)    |
| Styling   | TailwindCSS 4.3.5         |
| CMS       | Directus 12.7.0          |
| Database  | PostgreSQL 18.7 (alpine)  |
| Cache     | Redis 8.2.13 (alpine)     |
| Language  | TypeScript 6.0.3          |
| SDK       | @directus/sdk 27.2.0      |
| i18n      | English (en), German (de) |

## Prerequisites

- **Node.js 24.24.0** for parity with CI and Docker
- **Docker** & **Docker Compose**
- **Git**

## Project Structure

```
├── src/
│   ├── components/       # Astro components
│   ├── layouts/          # Page layouts
│   ├── lib/              # Core libraries (CMS, Redis, i18n)
│   ├── pages/            # Astro pages (routes)
│   │   ├── api/          # API endpoints (contact, weather)
│   │   ├── en/           # English pages
│   │   └── de/           # German pages
│   ├── scripts/          # Client-side scripts
│   └── styles/           # Global styles
├── public/               # Static assets (fonts, images)
├── scripts/              # Build & sync scripts
├── docker-compose.yml    # Development stack
├── docker-compose.prod.yml # Production stack
└── Dockerfile            # Astro production build
```

---

## Local Development

### 1. Clone & Install Dependencies

```bash
git clone <repository-url>
cd uradotdesign
npm install
```

### 2. Configure Environment

Copy the example environment file and customize:

```bash
cp env.example .env
```

Edit `.env` with your values:

```bash
# Directus URLs
PUBLIC_DIRECTUS_URL=http://localhost:8055
DIRECTUS_URL=http://localhost:8055

# Directus and website public URLs
PUBLIC_URL=http://localhost:8055
SITE_URL=http://localhost:3000

# Directus Admin Credentials
KEY=your-random-uuid-here
SECRET=your-random-secret-here
ADMIN_EMAIL=admin@ura.design
ADMIN_PASSWORD=your-secure-password

# Database
POSTGRES_USER=directus
POSTGRES_PASSWORD=your-secure-database-password
POSTGRES_DB=directus

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_URL=redis://redis:6379

# Weather API (optional - get key at https://openweathermap.org/api)
OPENWEATHER_API_KEY=your-api-key-here
WEATHER_LOCATION=Berlin
WEATHER_CACHE_TTL=900

# i18n
DEFAULT_LOCALE=en
AVAILABLE_LOCALES=en,de
```

### 3. Start Backend Services

Start PostgreSQL, Redis, and Directus:

```bash
npm run directus:start
# or
docker-compose up -d
```

Wait for all services to be healthy (check with `docker-compose ps`).

Directus will be available at: **http://localhost:8055**

On an empty database, follow [CMS provisioning](docs/cms-provisioning.md) before
starting Astro. It installs the current native schema, extensions, shared views,
roles and required service credentials. See [the editing guide](docs/cms-editing.md)
for translations, drafts, visibility, scheduling, blocks and shared settings.

### 4. Start Astro Development Server

```bash
npm run dev
```

The site will be available at: **http://localhost:3000**

### Development Commands

| Command                  | Description                        |
| ------------------------ | ---------------------------------- |
| `npm run dev`            | Start Astro dev server (port 3000) |
| `npm run build`          | Build for production               |
| `npm run preview`        | Preview production build           |
| `npm run directus:start` | Start Docker services              |
| `npm run directus:stop`  | Stop Docker services               |
| `npm run directus:logs`  | View Directus logs                 |

---

## Production Deployment

The Hetzner VPS is accessed with `ssh root@ura.design`. The checkout is
`/var/www/ura-prototype/uradotdesign`, Compose project `uradotdesign`.
GitHub Actions verifies each main commit, deploys that exact commit over SSH,
and checks English/German content routes. See [the maintenance runbook](docs/operations.md)
for backups, the website credential rollout, rollback, and Directus 12 licensing.

Directus 12.7.0 uses the issued Open Innovation Grant via the private server
environment. Compose builds a small, checksum-guarded correction to its native
block picker; see [Directus image and toolchain upgrades](docs/directus-ui-patch.md).

### Media library

After provisioning the website identity, run `docker exec -i directus_cms node --input-type=module - < scripts/setup-media-alt.mjs` from a POSIX shell. This repeatable step adds English and German alt fields to Files and grants the website account read access. Keep existing file descriptions for credits.

Fill both fields for informative images. A local alternative can describe the image’s role on a specific page. Use an empty alt for decoration. Shared custom HTML uses library descriptions for both languages. Responsive pictures offer AVIF with a WebP fallback. Blur placeholders use a separate tiny WebP. The two optimized hero videos and poster apply only to the matching original file revision.
TypeScript remains on 6 because Astro's checker requires its
JavaScript API; TypeScript 7 is not a compatible drop-in for this toolchain yet.

### Option 1: Docker Compose (Recommended)

The production setup uses `docker-compose.prod.yml` which includes:

- Astro (SSR Node.js server)
- Directus CMS
- PostgreSQL
- Redis

#### 1. Configure Production Environment

Create a `.env` file on your server:

```bash
# Domain configuration
DOMAIN_NAME=ura.design

# Directus
KEY=<generate-random-uuid>
SECRET=<generate-random-uuid>
ADMIN_EMAIL=admin@ura.design
ADMIN_PASSWORD=<secure-password>

# Database
POSTGRES_USER=directus
POSTGRES_PASSWORD=<secure-password>
POSTGRES_DB=directus

# Weather API
OPENWEATHER_API_KEY=<your-api-key>
WEATHER_LOCATION=Berlin

# i18n
DEFAULT_LOCALE=en
AVAILABLE_LOCALES=en,de
```

#### 2. Deploy with Docker Compose

```bash
bash scripts/prepare-cms-css.sh directus_cms
docker compose -f docker-compose.prod.yml build \
  --build-arg CMS_CLASSES_SHA256="$(sha256sum .cms-build/classes.html | cut -d ' ' -f1)" astro
docker compose -f docker-compose.prod.yml up -d --wait --wait-timeout 240
```

#### 3. Configure Nginx Reverse Proxy

Example Nginx configuration:

```nginx
# Main site
server {
    listen 443 ssl http2;
    server_name ura.design;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    location / {
        proxy_pass http://127.0.0.1:4321;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}

# Directus CMS
server {
    listen 443 ssl http2;
    server_name cms.ura.design;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    client_max_body_size 500M;

    location / {
        proxy_pass http://127.0.0.1:8055;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Option 2: Manual Deployment

#### 1. Build Astro

```bash
node --env-file=.env scripts/scan-cms-tailwind.mjs --output=.cms-build/classes.html
CMS_CLASSES_INPUT=.cms-build/classes.html REQUIRE_CMS_CLASSES=true npm run build
```

This creates a `dist/` folder with:

- `dist/server/` - Node.js server files
- `dist/client/` - Static assets

#### 2. Run the Server

```bash
NODE_ENV=production node ./dist/server/entry.mjs
```

The server runs on port 4321 by default.

---

## CMS Administration

### Accessing Directus

- **Development:** http://localhost:8055
- **Production:** https://cms.your-domain.com

Login with the `ADMIN_EMAIL` and `ADMIN_PASSWORD` credentials.

### Collections Reference

#### Global Settings (Singletons)

| Collection               | Description                                          |
| ------------------------ | ---------------------------------------------------- |
| `site_settings`          | Global site configuration (SEO, contact, branding)   |
| `header_settings`        | Header behavior (sticky, blur, weather display)      |
| `footer_settings`        | Footer configuration (newsletter, social, copyright) |
| `hero_section`           | Homepage hero section content                        |
| `about_page`             | About page content and sections                      |
| `contact_section`        | Contact section labels and headings                  |
| `clients_section`        | Clients section heading                              |
| `accessibility_settings` | Accessibility options (skip links, ARIA, focus)      |

#### Content Collections

| Collection                | Description                                       |
| ------------------------- | ------------------------------------------------- |
| `services`                | Service offerings with multilingual content       |
| `service_steps`           | Process steps for each service (O2M → services)   |
| `service_activities`      | Accordion activities per service (O2M → services) |
| `service_checklist_items` | Checklist items per service (O2M → services)      |
| `service_subservices`     | Sub-services list per service (O2M → services)    |
| `case_studies`              | Portfolio case studies (light/dark + responsive hero images)     |
| `case_study_sections`       | Content sections within case studies (O2M)                       |
| `case_study_section_images` | Theme + responsive image blocks within sections (O2M → sections) |
| `case_study_categories`     | Categories for case studies                                      |
| `posts`                   | Blog posts                                        |
| `pages`                   | Single-column pages                               |

#### People & Organizations

| Collection     | Description                    |
| -------------- | ------------------------------ |
| `team_members` | Team member profiles and bios  |
| `clients`      | Client logos and information   |
| `testimonials` | Client testimonials and quotes |

#### Navigation & UI

| Collection         | Description                        |
| ------------------ | ---------------------------------- |
| `navigation_links` | Header navigation menu items       |
| `social_links`     | Social media links (footer/header) |

#### About & Company

| Collection       | Description                              |
| ---------------- | ---------------------------------------- |
| `company_values` | Company values (accordion on About page) |
| `approaches`     | Approach methodology cards               |
| `certifications` | Company certifications and awards        |

#### Localization

| Collection     | Description                              |
| -------------- | ---------------------------------------- |
| `translations` | UI string translations (key-value pairs) |

#### Form Submissions

| Collection            | Description                           |
| --------------------- | ------------------------------------- |
| `contact_submissions` | Contact form submissions (write-only) |

### Adding Content

1. Log into Directus admin panel
2. Navigate to the desired collection
3. Create/edit items with both English (`_en`) and German (`_de`) field variants
4. Set `status` to "published" for items to appear on the site

---

## API Endpoints

| Endpoint       | Method | Description             |
| -------------- | ------ | ----------------------- |
| `/api/contact` | POST   | Contact form submission |
| `/api/weather` | GET    | Weather data (cached)   |

### Contact Form

```bash
curl -X POST http://localhost:3000/api/contact \
  -H "Content-Type: application/json" \
  -d '{
    "first_name": "John",
    "last_name": "Doe",
    "email": "john@example.com",
    "message": "Hello!",
    "contact_preference": "email"
  }'
```

### Weather API

```bash
curl "http://localhost:3000/api/weather?location=Berlin"
```

---

## Caching

The site uses Redis for caching:

- **CMS data:** Cached for 1 hour (configurable via `DIRECTUS_CONFIG_CACHE_TTL`)
- **Weather data:** Cached for 15 minutes. `WEATHER_CACHE_TTL` is read at runtime and accepts whole seconds from 60 to 86400; invalid values use 900. Missing credentials or provider failures show unavailable weather, never sample measurements. The API returns an uncached 503 in that case.

Cache is automatically invalidated when content changes in Directus.

Rate-limit increments and expiration run atomically in Redis. To run the Redis integration test locally, set `REDIS_TEST_URL` to an isolated Redis instance before `npm test`. CI supplies its own ephemeral Redis service. The integration test checks concurrent requests, fixed-window expiration and recovery of older counters without a TTL.

---

## Internationalization

The site supports English and German with URL-based routing:

- English: `/en/` (default)
- German: `/de/`

Content fields in Directus use suffixes:

- `title_en`, `title_de`
- `description_en`, `description_de`

---

## Troubleshooting

### Directus won't start

Check if PostgreSQL is healthy:

```bash
docker-compose logs postgres
```

### Redis connection errors

Verify Redis is running:

```bash
docker-compose exec redis redis-cli ping
```

### Assets not loading

Verify `PUBLIC_DIRECTUS_URL` is correctly set and accessible from the browser.

---

## Environment Variables Reference

| Variable              | Required | Default                 | Description                   |
| --------------------- | -------- | ----------------------- | ----------------------------- |
| `DIRECTUS_URL`        | Yes      | `http://localhost:8055` | Internal Directus URL (SSR)   |
| `PUBLIC_DIRECTUS_URL` | Yes      | `http://localhost:8055` | Public Directus URL (browser) |
| `KEY`                 | Yes      | -                       | Directus encryption key       |
| `SECRET`              | Yes      | -                       | Directus secret key           |
| `ADMIN_EMAIL`         | Yes      | `admin@ura.design`      | Directus admin email          |
| `ADMIN_PASSWORD`      | Yes      | -                       | Directus admin password       |
| `POSTGRES_USER`       | No       | `directus`              | Database user                 |
| `POSTGRES_PASSWORD`   | No       | `directus`              | Database password             |
| `POSTGRES_DB`         | No       | `directus`              | Database name                 |
| `REDIS_HOST`          | No       | `localhost`             | Redis host                    |
| `REDIS_PORT`          | No       | `6379`                  | Redis port                    |
| `OPENWEATHER_API_KEY` | No       | -                       | OpenWeatherMap API key        |
| `WEATHER_LOCATION`    | No       | `Berlin`                | Default weather location      |
| `DEFAULT_LOCALE`      | No       | `en`                    | Default language              |
| `AVAILABLE_LOCALES`   | No       | `en,de`                 | Supported languages           |

---

## License

Copyright © Ura Design
