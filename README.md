# Rohaan Constructions website

A fast, static website for Rohaan Constructions. Leads from every form go into a Google Sheet, and the sales team gets an email for each new lead.

- **Homepage:** `/`
- **All projects (with search):** `/projects/`
- **One page per project:** `/projects/rohaan-elite/` and so on
- **Ad landing pages** (hidden from Google, no menu): `/lp/rohaan-elite/`, `/lp/rohaan-daisy-garden/`, `/lp/rohaan-lily-garden/`, `/lp/rohaan-tulip-garden/`, `/lp/rohaan-crest/`, `/lp/premium-plots-perumbakkam/`
- **After a form is sent:** `/thank-you/`
- **Privacy policy:** `/privacy-policy/`

---

## 1. Where leads go

Every form on the site submits to this **Google Form**:
https://docs.google.com/forms/d/e/1FAIpQLSdp-2yGIcIIybKNcI5ouyazUjHFSXS6fIXv1RWL3VW-amj2tg/viewform

See leads in the form's **Responses** tab, or click **Link to Sheets** there to get them in a Google Sheet. Turn on **Get email notifications for new responses** (Responses tab → ⋮) to get an email for each lead.

| Website field | Google Form question |
|---|---|
| Full name | Ful Name (`entry.10361846`) |
| Mobile number (sent as +91 XXXXXXXXXX) | Mobile Number (`entry.1232327458`) |
| Interested in (sent as e.g. "Rohaan Elite, Velachery") | Interested in (`entry.1340832741`) |
| Configuration | Configuration (`entry.781339430`) |
| Budget | Budget (`entry.1439097774`) |
| Page URL (filled in automatically) | Page (`entry.326810939`) |

The connection lives in `src/components/LeadForm.astro` (the `endpoint` and `E` lines). **Don't delete or recreate these questions** in the form: each has a fixed ID, and a new question gets a new ID that the website won't know about. Renaming a question is fine.

Without JavaScript, the browser posts to the Google Form directly and Google shows its own "response recorded" page instead of `/thank-you/`.

### CRM (Google Sheets), shared by all sites and the voice agent

`apps-script/Code.gs` is a basic CRM: one Google Sheet that collects leads from every website and from the ElevenLabs Tamil voice agent. Each lead is tagged with its site and channel. The team works the **Status, Assigned To, Next Follow-up, Last Contacted** and **Notes** columns. It also gives you:
- a **Dashboard** tab: totals, new leads, follow-ups due, and leads by site, status and channel;
- a **Sites** tab: one row per site, with the email address that gets the alert for that site;
- duplicate flagging: the same phone number on the same site within 24 hours is marked Duplicate;
- an optional 9 AM daily summary per site (run `createDailyTrigger` once).

Setup (one time, about 5 minutes):
1. Create a new Google Sheet (e.g. "Leads CRM"). Open **Extensions → Apps Script**, replace the code with `apps-script/Code.gs`, and save.
2. Pick **setupCRM** in the toolbar, then click **Run**. Allow the permissions it asks for. It builds the tabs, and the execution log shows a **voice-agent key**. Keep it private.
3. Click **Deploy → New deployment → Web app**. Set Execute as: **Me** and Who has access: **Anyone**. Deploy, then copy the URL ending in `/exec`.
4. In this repo, set `crm_endpoint` in `src/content/site.json` to that URL, then push. Forms then send each lead to the CRM as well as to the Google Form and WhatsApp.
5. In the **Sites** tab, enter the alert email in the Notify Email column for each site.
6. **CRM login:** reload the sheet. A **CRM** menu appears. Choose **CRM → Add user / reset password** to create your login; the first user becomes admin. Open the `/exec` URL in a browser to sign in. Add more users the same way. In the **Users** tab, set Role (`admin` sees every site; `agent` sees only the sites listed in Sites, e.g. `rohan.puli.dev`) and set Active to `No` to block someone.

In the CRM web page the team can search and filter leads, tap to call or WhatsApp, and update Status, Assigned To, Next Follow-up and Notes. Changes save straight to the sheet. Passwords are stored as salted hashes, sessions last 6 hours (or 30 days with "Keep me signed in", on by default; signing out or setting a user to Active: No ends it), and 5 wrong passwords lock a username for 15 minutes.

After changing `Code.gs`, publish the change: **Deploy → Manage deployments → Edit → Version: New version → Deploy**. The URL stays the same.

Other sites: post the same form fields (`name, phone, project, bhk, budget, site, page_url`) to the same `/exec` URL. A new site adds itself to the Sites tab on its first lead.

The voice agent posts JSON to `/exec?key=<voice-agent key>`. JSON without the key is ignored, so nobody else can inject voice leads.

### Voice agent (ElevenLabs, Tanglish / Hindi / Hinglish / English)

Every page except /thank-you/ shows "Talk to Janani", an ElevenLabs voice agent. She greets in Tanglish (Tamil + English). If the visitor speaks Hindi or Hinglish she switches to Hinglish with a Hindi voice, and to English for English speakers. It answers from the website's own content, collects name, mobile, project, BHK, budget and visit time, and never quotes prices other than "from ₹67 lakhs".
- Agent id: `src/content/site.json` → `voice_agent_id` (set it to `""` to remove the widget).
- The widget script loads only after the first scroll, tap or key press (or 6 seconds), so page speed is unaffected.
- The agent only works on rohan.puli.dev, pulidevan.github.io, rohaanconstructions.com and elevenlabs.io (allowlist in ElevenLabs → Agent → Security). Limits: 5 calls at once, 300 a day.
- Call transcripts and the extracted lead details are in ElevenLabs → Agents → Conversations.
- When the agent's facts change (new project, prices, RERA numbers), update its prompt in ElevenLabs too.
- Leads she collects go to the same Google Sheet as the website forms (Page column ends in "(voice agent)"). She reads the number back and saves only after the visitor says it is correct.

### Text chatbots (Gemini and Groq, Tanglish / Hindi / Hinglish / English)

Two chat buttons sit at the bottom right, above WhatsApp:
- **Ask Janani** (brown): the visitor chooses the AI with the "Answer with Gemini / Groq" switch at the top of the chat. It starts on `src/content/site.json` → `chat_bot` (`"gemini"` or `"groq"`). A link ending in `?bot=groq` or `?bot=gemini` preselects one.
- **Groq chat** (dark, lightning icon): a separate chat that always uses Groq.

If the chosen AI is busy or down, the other one answers and the chat says so ("Answered by Gemini (Groq was busy)"), so no lead is lost. Both chatbots have the same job as the voice agent: it answers only from the website's facts, links to the right project page, collects name, mobile, project, BHK, budget and visit time, and reads the number back before saving. Leads go to the Google Sheet (Page column ends in "(chatbot)") and to the CRM Leads tab (channel "Chatbot"). If the visitor gives a visit time after their details were saved, the chatbot saves the lead once more with that time.

The website never holds an AI key. The page talks only to the CRM Apps Script, which keeps the keys in its Script Properties and calls the AI. To switch it on:
1. In the CRM sheet: **Rohaan CRM → Set Gemini API key (chatbot)** (key from aistudio.google.com → API keys; restrict it to the Generative Language API), and **Rohaan CRM → Set Groq API key (chatbot)** (key from console.groq.com → API Keys). With only one key set, that AI answers both chats.
2. Apps Script → **Deploy → Manage deployments → Edit → New version → Deploy** (same /exec URL).
3. Put that /exec URL in `src/content/site.json` → `chat_endpoint`, then publish the site. An empty `chat_endpoint` hides both chatbots. To remove only the Groq button, delete its `<ChatBot id="rcg" …/>` line in `src/layouts/Base.astro`.

- Models: Gemini `gemini-3.5-flash-lite` (about 1–2 s a reply) and Groq `qwen/qwen3.8-27b` (about 0.5 s). To change them, add Script Properties `GEMINI_MODEL` / `GROQ_MODEL`.
- Groq's free tier allows only about 7,000 input tokens a minute, roughly 3–4 chat messages a minute across the whole site. Beyond that, Gemini answers. For real traffic, upgrade Groq to its Dev tier (console.groq.com → Settings → Billing).
- Limits, so the key cannot be abused: 40 messages per chat, 60 a minute and 3,000 a day across the site. Over the limit, the chat points visitors to WhatsApp.
- The chat history stays in the visitor's browser tab only (sessionStorage). Nothing is stored except the saved lead.
- The prompt is `chatPrompt_()` in `apps-script/Code.gs`. Update it when facts change, the same as the voice agent's prompt.

### Outbound demo agent (any client)

A separate ElevenLabs agent, "Outbound Demo – Multilingual Sales Caller", calls leads. It opens in Indian English and switches to Hinglish or Tanglish to match the lead, aims for one next step (visit, demo or callback), and confirms the day and time. Everything about the client is filled in per call, so the same agent works as a demo for any business:

| Variable | Example |
|---|---|
| `lead_name` | Rahul |
| `agent_name` | Janani |
| `company_name` | Rohaan Constructions |
| `offer` | 2 and 3 BHK apartments in Chennai |
| `lead_context` | filled an enquiry form on the website last week |
| `key_facts` | The only facts the agent may say (projects, starting price, USPs) |
| `call_goal` | book a free site visit this week |
| `callback_number` | 95970 88298 |

The defaults are Rohaan's, so it works as a demo right away. After each call, ElevenLabs → Conversations shows the outcome (booked, callback, not interested, do-not-call…), the agreed time, the language, interest level and notes.
To place real calls, connect a phone number in ElevenLabs → Phone numbers (Twilio, Exotel or SIP). Then use Outbound call or Batch calling, with a CSV whose column names match the variables above.

## 2. Tracking (Meta Pixel, Google Analytics 4, Google Ads)

Add the IDs to `.env` and rebuild. Leave any of them empty and that tag is simply not added.

| Setting | Example | Where to find it |
|---|---|---|
| `PUBLIC_META_PIXEL_ID` | `123456789012345` | Meta Events Manager → Data sources |
| `PUBLIC_GA4_ID` | `G-XXXXXXX` | GA4 → Admin → Data streams |
| `PUBLIC_GADS_ID` | `AW-123456789` | Google Ads → Goals → Conversions → tag setup |
| `PUBLIC_GADS_LEAD_LABEL` | `AbCdEfGh123` | The part after the `/` in the conversion's `send_to` |

What gets sent:
- **Every page:** PageView (Meta) and page_view (GA4).
- **Only on `/thank-you/`, once per lead:** Meta `Lead`, GA4 `generate_lead`, and the Google Ads conversion. Refreshing the thank-you page does not count the lead again.
- **Clicks on a phone number or WhatsApp button:** Meta `Contact`, GA4 `click_call` or `click_whatsapp`.

To keep the pages fast, tags load only after the visitor's first scroll, tap or key press, or 3 seconds after the page loads, whichever comes first.

## 3. Build and publish

You need **Node.js 22** or newer (`.nvmrc` is included).

```bash
npm install
cp .env.example .env        # then fill in the values
npm run build               # creates the dist/ folder
npm run preview             # optional: view the built site at http://localhost:4321
```

Checks you can run after a build:
```bash
npm run test:phone          # phone-number validation rules
npm run check:budget        # page weight and JavaScript limits
```

### Hostinger by hand (if ever needed)
1. Run `npm run build`.
2. In Hostinger hPanel open **Files → File Manager** for the domain and go into `public_html`.
3. Delete the old site files (keep a backup first), then upload **everything inside** the `dist/` folder, including the hidden `.htaccess` files (in `dist/` and `dist/_astro/`). If you zip `dist/` first, upload the zip and use **Extract**.
4. Turn on SSL for the domain in hPanel if it is not already on. The `.htaccess` file redirects to `https://www.`; if the site should run without `www`, edit the redirect block at the top of `.htaccess`.

The `.htaccess` turns on compression, caches the `/_astro/` files for one year (their names change on every build) and makes browsers re-check HTML pages every time, so updates show immediately.

### How releases work: staging first, live after approval
Every push to `main` runs `.github/workflows/pages.yml`:

1. **Staging:** builds and publishes to **https://pulidevan.github.io/rohaan-constructions/** (about 2 minutes).
2. **Approval:** the run pauses at **Live (rohan.puli.dev)**. Check the staging site, then in the repo's **Actions** tab open the run → **Review deployments** → tick *production* → **Approve and deploy**. Choose **Reject** to keep the live site as it is.
3. **Live:** after approval, the site is built for the domain root and uploaded to Hostinger (`scripts/deploy-hostinger.mjs`).

One-time setup: the live step needs a Hostinger API token stored as a secret in the *production* environment. Create the token in hPanel → Account → API, then run:
```bash
gh secret set HOSTINGER_API_TOKEN --env production --repo pulidevan/rohaan-constructions
```
(paste the token when asked), or add it at GitHub → repo **Settings → Environments → production → Add secret**.

The staging build sets `BASE_PATH=/rohaan-constructions` so links work under the sub-path. The live build doesn't. In code, write internal links as `u('/path/')` (from `src/lib/data.ts`) so they work in both places.

To move "live" to the client's real domain later, change `HOSTINGER_DOMAIN` (and the environment URL) in the workflow.

### Netlify or Cloudflare Pages (alternatives)
- **Netlify:** connect the repository. `netlify.toml` already sets the build command and the `dist` folder. Add the `PUBLIC_*` values under **Site settings → Environment variables**.
- **Cloudflare Pages:** build command `npm run build`, output folder `dist`, and environment variables `NODE_VERSION=22` plus the `PUBLIC_*` values. Cache headers come from `public/_headers`.

## 4. Editing content (no coding needed)

All text and project data live in two files. Edit them, then rebuild and upload.

- **`src/content/projects.json`**: one block per project. Change `status` to one of `pre-launch`, `ongoing`, `for-sale`, `sold-out`. Set `campaign_page` to `true` to create an `/lp/` landing page for it. Fill in `rera` and `amenities` when you have them.
- **`src/content/site.json`**: phone numbers, address, social links, headline copy, trust points, testimonials, form options and the starting price line.

**Adding or replacing a project photo:** put the image in `src/assets/projects/` and write its file name in that project's `image` field, with a short description in `image_alt`. Use a large original (at least 1600 px wide is ideal); the site makes the small, fast versions automatically.

**Adding a walkthrough video:** put the YouTube video ID (the part after `v=` in the link) into `youtube_video_id` in `site.json`. The video shows as a thumbnail and only loads when someone presses play.

## 5. How the form protects you from losing leads and from spam

- Phone numbers are checked before sending: 10 digits starting with 6–9. `+91`, a leading `0`, spaces and dashes are all accepted.
- The button locks while sending, so a double-click sends only one lead.
- If the internet drops while sending, the visitor sees a **Send on WhatsApp instead** button with their details already filled in.
- Without JavaScript the form still works: it posts straight to the Google Sheet, which shows a short "Thank you, Continue" page that links back to `/thank-you/`.
- Spam checks: a hidden "website" field that only bots fill in, and forms submitted in under 2 seconds are quietly ignored. Both show the visitor a normal thank-you page.

## 6. Still to do before launch

- [ ] **RERA registration number** for each project (`projects.json → rera`). The site does not show it until it is filled in.
- [ ] **Amenities list** for each project
- [ ] **Floor plans**
- [ ] **Photos for Rohaan Crest and Premium Plots.** These show a "Photos coming soon" panel for now.
- [ ] **Brochure PDFs**
- [ ] **Exact map location** for each project. Map links currently open a search for the locality (`projects.json → map_query`).
- [ ] **Verify two phone numbers:** +91 96293 98008 and +91 97890 98008. On the old site both of these dialled +91 93847 74405. They are hidden (`"show": false` in `site.json`) until confirmed.
- [ ] **Privacy policy legal review** (marked TODO-legal-review on the page): Grievance Officer name, effective date and the data-retention period.
- [ ] Add tracking IDs (section 2) and confirm the Lead event in Meta Events Manager and Google Ads.
- [ ] Optional: a YouTube walkthrough video ID.

## Project structure

```
src/content/       projects.json, site.json (all editable content)
src/assets/        logo and project photos (optimised automatically at build)
src/pages/         one file per page type
src/components/    reusable building blocks (LeadForm, ProjectCard, ...)
src/scripts/       lead-form.js, tracking-loader.js, filters.js, phone.js
src/styles/        global.css (colours and spacing at the top)
apps-script/       Code.gs: the multi-site Google Sheets CRM
public/            robots.txt, favicons, og-default.jpg, .htaccess, _headers
reports/           Lighthouse reports (mobile)
scripts/           budget and phone-validation checks
```
