# Teacher pages setup (about 15 minutes, once)

The page at kenchahouse.ca/teachers/ has no class content in it. A free Google Apps Script
emails the sign-in codes, checks your list of allowed emails, and sends the class plan only
to teachers who are signed in. This folder starts with `_`, so GitHub Pages never publishes it.

**Do this signed in as kenchahouse@gmail.com**, so the codes come from that address. Use a new
Sheet, not the sign-ups Sheet, so teacher access stays apart from the families' details.

## 1. Upload the class plan
Upload `korean-class-content.json` to Google Drive (anywhere in My Drive). Keep the file name.
Don't share the file, and **never add it to this repository, because the repository is public**.

## 2. Make the Sheet
1. Go to sheets.new and name the Sheet **Kencha House teachers**.
2. Click **Extensions > Apps Script**.
3. Delete what's in the editor, paste in all of `Code.gs` from this folder, and click the save icon.

## 3. Run setup once
1. In the toolbar, pick **setup** in the function list and click **Run**.
2. Google asks for permission. Click **Review permissions**, choose kenchahouse@gmail.com,
   then **Advanced > Go to project (unsafe) > Allow**. ("Unsafe" only means Google hasn't
   reviewed your own script.)
3. The log should say **Found the class plan: 6 weeks**.

## 4. Add the teachers
In the Sheet, open the **Allowed emails** tab. Type one email in each row of column A, and a
name in column B if you like. Add your own email too, so you can test it.

## 5. Deploy it as a web app
1. Click **Deploy > New deployment**, then the gear next to "Select type" > **Web app**.
2. Description: `Teacher pages`. Execute as: **Me**. Who has access: **Anyone**. (Anyone can reach
   the sign-in page. Only emails on your list can get past it.)
3. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

## 6. Connect the website
Paste the URL between the quotes in `teachers/teachers-config.js`, or send it to Claude to do it.
Until then, the page says that teacher sign-in opens soon.

## 7. Test it
Open kenchahouse.ca/teachers/ on your phone and sign in with your own email. Then try an email
that isn't on the list: no code should arrive.

## Day to day
- **New teacher:** add their email to the **Allowed emails** tab and send them kenchahouse.ca/teachers/.
- **Teacher leaves:** delete their row. The next time the page loads, it asks them to sign in and they can't.
- **Lost phone:** run `signEveryoneOut` from the Apps Script editor. Everyone signs in again with a new code.
- **Class plan changes:** upload the new `korean-class-content.json` to Drive. The newest one is used.
  Teachers see it the next time they open the page.

## Good to know
- A code works once, for 10 minutes, with 5 tries. A phone stays signed in for 30 days.
- One email can ask for 5 codes an hour. All teachers together can ask for about 40 a day, because
  Google allows 100 emails a day from this account and sign-ups use some of them.
- A signed-in teacher can still take screenshots or pass on what they read.
- **After any script change:** Deploy > Manage deployments > pencil icon > Version:
  **New version** > Deploy. The URL stays the same.
