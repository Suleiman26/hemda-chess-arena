# תחרות השחמט – אתר בליץ אונליין

אתר: https://suleiman26.github.io/hemda-chess-arena/

- הרשמה בבקשה, ואישור של המארגן (עם מייל לתלמיד).
- אירועי בליץ: המערכת מצמידה יריבים בדירוג קרוב; כולם מתחילים מ-1200 (Elo, K=32).
- השרת (Supabase) בודק כל מהלך, מנהל את השעונים ושומר כל מהלך.

## מבנה
- `index.html`, `assets/` – האתר (נבנה מ-`src/` עם `npm run build`).
- `supabase/001_schema.sql` – טבלאות וחוקי קריאה.
- `supabase/002_logic.sql` – שעון, תוצאות, דירוג, הצמדת זוגות, פעולות.
- `supabase/003_permissions.sql` – מי רשאי להפעיל איזו פעולה.
- `supabase/functions/` – register (בקשת הרשמה), admin (אישור + מייל), move (בדיקת מהלך).

סודות בשרת (לא בקוד): `GMAIL_USER`, `GMAIL_APP_PASSWORD`.
