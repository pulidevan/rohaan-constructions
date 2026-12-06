# Build plan — Rohaan Constructions website

## Stack
Astro 6 (static output), plain CSS with custom properties, vanilla JS only where needed,
astro:assets for images (AVIF + WebP + JPEG fallback), @fontsource woff2 (latin subset) self-hosted,
Lucide icons inlined from `lucide-static` at build time. Node 22 (`.nvmrc`).

## Data
- `src/content/site.json`: brand, phones, socials, copy, trust points, testimonials, form options, TODOs
- `src/content/projects.json`: 10 projects (6 with `campaign_page: true`)
- `src/lib/projects.ts`: typed loader and image map (slug → imported asset)

## Pages
| Route | File | Notes |
|---|---|---|
| `/` | `pages/index.astro` | Full homepage, client-side search + status filter |
| `/projects/` | `pages/projects/index.astro` | Target of the no-JS search form; reads `?loc&type&bhk` with JS |
| `/projects/[slug]` | `pages/projects/[slug].astro` | 10 pages, minimal nav, compact form above the fold |
| `/lp/[slug]` | `pages/lp/[slug].astro` | 6 campaign pages, noindex, no outbound links, 3-field form |
| `/thank-you` | `pages/thank-you.astro` | Conversion events, de-duplicated by `event_id` |
| `/privacy-policy` | `pages/privacy-policy.astro` | DPDP Act 2023 aligned, TODO-legal-review |
| `/404` | `pages/404.astro` | Links to live projects |

## Components
SEOHead, StickyNav, MinimalNav, Hero, SearchBar, StatsRow, FeatureCard, ProjectCard, ProjectFilter,
ProjectImage, TestimonialCard, LeadForm (full | compact, `lockProject`), FloatingWhatsApp,
MobileStickyCTA, YouTubeFacade, Footer, TrackingLoader, Icon.

## Scripts (src/scripts)
- `lead-form.js`: attribution capture (sessionStorage), validation, honeypot, 2s timer, no-cors submit, WhatsApp fallback
- `tracking-loader.js`: delayed tag loader (first interaction or 3 s), click tracking for tel:/wa.me
- `filters.js`: search bar + status chips on `/` and `/projects/`

## Steps
1. Scaffold, copy client photos into `src/assets/projects/`
2. Content JSON, layout, CSS tokens, components
3. Pages, sitemap, robots, manifest, favicons, OG image, `.htaccess`, `netlify.toml`, `_headers`
4. Apps Script `apps-script/Code.gs`, README, `.env.example`
5. Build, budget check script, phone validation test, Lighthouse runs → `/reports`
6. Fix every failure, write TODO list
