GVPCEW CLOUD NOTES — PPTX VIEW UPDATE

WHAT IS NEW
- After login, .pptx files show "View PPTX" and "Download".
- View PPTX opens a slide preview with Previous/Next buttons.
- PDF view and all existing features remain unchanged.
- Old .ppt (1997-2003) files are download only. In Microsoft PowerPoint or WPS, choose Save As -> .pptx, then upload the new .pptx file to preview it.

INSTALL
1. Back up your existing folder.
2. Replace index.html, style.css, and app.js with these 3 files.
3. In app.js lines 4 and 5, copy your existing Supabase Project URL and PUBLISHABLE/anon key into the placeholders. DO NOT paste service_role/secret key.
4. Save all files (Ctrl+S). Refresh your local Live Server webpage. Log in and click "View PPTX" for your AI UNIT-1 PPT.pptx file.
5. For Netlify, redeploy the folder containing the 3 updated files. No new Supabase SQL is needed for this preview change.

IMPORTANT
- Requires Internet to load JSZip and PptxViewJS script libraries from jsDelivr; preview runs in the browser. This feature was syntax-checked, not verified with your actual Supabase account or PowerPoint files. Rendering may not match every PowerPoint effect.
- Files remain in the user's browser for preview; no need to make your Supabase bucket public. Keep it PRIVATE with authenticated access rules.
