# Certificates folder

Put Navya's certificate files here. Each file must use the exact name below.
The extension can be `.pdf`, `.png`, `.jpg`, `.jpeg` or `.webp`.

| File name (any of those extensions) | Shown on card |
|---|---|
| `ibm-national-finalist`        | IBM SkillsBuild × SkillUp Hackathon: National Finalist |
| `ibm-regional-finalist`        | IBM SkillsBuild: Regional Finalist |
| `skillup-certificate-of-merit` | SkillUp Online: Regional Finalist Certificate of Merit |
| `aws-sbg-leader-badge`         | AWS SBG Leader Badge (or paste the Credly URL in `js/links.js`) |
| `flipkart-grid-8`              | Flipkart GRiD 8.0 semi-finalist |
| `udbhav-inter-iiit`            | UDBHAV Inter-IIIT Hackathon, Round 2 |
| `algoutsav-2026`               | AlgoUtsav 2026, preliminary round |
| `gdg-techsprint-nexgen`        | GDG TechSprint · NexGen |
| `osc-global-contributor`       | Open Source Connect: Global Contributor |
| `osc-global-workshop`          | Open Source Connect: Global Workshop |
| `nobel-research-sprint`        | Nobel Research Sprint, Round 1 |
| `dataworks-volunteer`          | DataWorks Club: Female Volunteer |

Example: `certificates/flipkart-grid-8.pdf`

## How it works
- While the site runs on a local server (`npx serve .`) or is hosted online,
  each card's "◆ certified" tag turns into a **"View certificate ↗"** link
  once its file is in this folder. Missing files just stay as plain tags.
- If you open `index.html` by double-clicking it, the site can't check which
  files exist, so it assumes `.pdf`. To use another format there, put the full
  file name in `js/links.js`, e.g. `"certificates/flipkart-grid-8.png"`.
- To link to an online certificate instead, such as Credly or Unstop, paste
  the full URL into `js/links.js`.
