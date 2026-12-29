# Project rules

After completing any code change or feature request:

- Run `npm run build` first and confirm there are zero TypeScript or Vite errors.
- If the build passes, automatically run `git add -A`, `git commit -m "<short descriptive commit message>"`, and `git push origin main` so Vercel deploys automatically.
- Never commit `.env` or secret files (double-check `.gitignore` excludes `.env`).
- If `npm run build` fails, fix the errors before committing or pushing.
