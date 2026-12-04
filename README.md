# Solomon
Praise Team Practice & Score App: a leader uploads a MusicXML score, fixes voice assignment, transposes and shares a link; team members practise their own part in the browser (per-voice mixer, tempo, loop).

## Local setup
1. `npm install`
2. Start Docker, then `npx supabase start` and copy the API URL and anon key into `.env.local` (see `.env.example`).
3. Create a leader: `SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SERVICE_ROLE_KEY=<service_role key> node scripts/create-leader.mjs you@example.com <password> "Team name"`
4. `npm run dev` and open http://localhost:5173

## Deploy (Cloudflare Pages)
- Build command `npm run build`, output `dist`, env vars `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` from the hosted Supabase project.
- `public/_redirects` sends all paths to `index.html` (client-side routing).
- Apply migrations to the hosted project with `npx supabase link` + `npx supabase db push`, and set Auth → Site URL to the Pages URL.

Piano: Splendid Grand Piano samples (public domain, AKAI) via smplr. Choir: "Choir Aahs" from the FluidR3_GM soundfont (MIT) via the MIDI.js soundfonts CDN (gleitz). Notation: Verovio (LGPL-3.0).
NWC import: NWC 2.75 text → MusicXML is a TypeScript port of nwc2musicxml (MIT); older binary .nwc files (1.30–2.05) are read with code vendored from [nwc-viewer](https://github.com/zz85/nwc-viewer) (GPL-2.0, `src/import/nwc/vendor/`).

## License
GPL-2.0 (see `LICENSE`).
