# Putting Pick-Up online

Do these in order. Each one says how to tell that it worked.

## 1. Database

Apply every file in `supabase/migrations`, in order, to the Supabase project. From this folder:

```bash
npx supabase login
npx supabase link --project-ref uowkpvpbxtbryaewxdqc
npx supabase db push
```

*Worked if* `npx supabase migration list` shows every file on both sides.

## 2. Sign-in codes

Supabase locks its email templates until you connect your own sender, so do that first. A personal Gmail account is free and enough for testing.

1. Turn on 2-Step Verification for the Gmail account, then create an app password at https://myaccount.google.com/apppasswords.
2. In Supabase, open **Authentication, Emails, SMTP Settings** and turn on custom SMTP. Host `smtp.gmail.com`, port `465`, username and sender email are the Gmail address, password is the app password without spaces.
3. In both the **Confirm sign up** and **Magic link** templates, choose **Source** and replace the body with:

```html
<p>Your Pick-Up code is <strong>{{ .Token }}</strong></p>
<p>If you didn't ask for it, ignore this email.</p>
```

Before launch, switch to an email service that sends from your own domain.

*Worked if* you sign in to the app with a code from your email.

## 3. Make yourself the admin

Sign in to the app once. Then, in the Supabase SQL editor:

```sql
insert into public.admins (user_id) select id from auth.users where email = 'YOUR EMAIL';
```

*Worked if* the You page shows **Open the admin page**.

## 4. Courts

```bash
npm run courts               # downloads and writes scripts/output/courts.csv, changes nothing
npm run courts -- --write    # loads them, after you fill in scripts/.env
```

Check 30 courts you know in the file first. At least 24 should be right.

## 5. Website and share links

Import the GitHub repo in Vercel. Add the four values from `.env.example`. Set `EXPO_PUBLIC_WEB_URL` to the address Vercel gives you, then deploy again.

*Worked if* a shared game link opens in a phone browser, and shows the game's name in a group chat.

## 6. Phones

The map needs an installable build. Expo Go will not work.

```bash
npx eas-cli login
npx eas-cli init
npx eas-cli build --profile preview --platform android
npx eas-cli build --profile preview --platform ios      # needs the Apple membership
```

Add the values from `.env.example` with `npx eas-cli env:create`, for the `preview` environment.

The app ids in `app.json` are `com.michaelnguyen.pickup`. They can't change after the first store upload, so decide before then.

## 7. Phone alerts

Alerts already show inside the app. To push them to phones too:

```bash
npx supabase functions deploy send-alerts --no-verify-jwt
npx supabase secrets set CRON_KEY=<a long random password>
```

Then, in the SQL editor, with the same password:

```sql
create extension if not exists pg_net;
select vault.create_secret('<the same password>', 'cron_key');
select cron.schedule('send alerts', '* * * * *', $$
  select net.http_post('https://uowkpvpbxtbryaewxdqc.supabase.co/functions/v1/send-alerts',
    headers := jsonb_build_object('x-cron-key', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_key')))
$$);
```

## Before strangers use it

- Terms, a privacy policy and a contact email. Both stores require them, and a lawyer should read the terms.
- The live database on Supabase's paid plan, for backups and so it never pauses.
- Words to refuse in names and notes: add rows to `private.blocked_words`.
- Error alerts, so a crash reaches you.
