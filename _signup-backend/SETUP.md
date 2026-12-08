# Sign-up form setup (about 15 minutes, once)

The sign-up pages on kenchahouse.ca send each sign-up to a free Google Apps Script.
It saves the sign-up to a Google Sheet and emails the parent the e-Transfer steps.
This folder starts with `_`, so GitHub Pages never publishes it.

**Do this signed in as kenchahouse@gmail.com**, so the emails come from that address.

## 1. Make the Sheet
1. Go to sheets.new and name the Sheet **Kencha House sign-ups**.
2. Click **Extensions > Apps Script**.
3. Delete what's in the editor, paste in all of `Code.gs` from this folder, and click the save icon.

## 2. Run setup once
1. In the toolbar, pick **setup** in the function list and click **Run**.
2. Google asks for permission. Click **Review permissions**, choose kenchahouse@gmail.com,
   then **Advanced > Go to project (unsafe) > Allow**. ("Unsafe" only means Google hasn't
   reviewed your own script.)
3. Back in the Sheet, a **Sign-ups** tab now has the column headings.

## 3. Deploy it as a web app
1. Click **Deploy > New deployment**, then the gear next to "Select type" > **Web app**.
2. Description: `Sign-up form`. Execute as: **Me**. Who has access: **Anyone**.
3. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

## 4. Connect the website
Open `signup/signup-config.js` and paste the URL between the quotes:

```js
window.KH_SIGNUP_ENDPOINT = "https://script.google.com/macros/s/XXXX/exec";
```

Commit it (or send the URL to Claude to do it). Until this is filled in, the page shows
"Online sign-up opens soon" and asks parents to email instead.

## 5. Test it
Sign up once with your own email at kenchahouse.ca/signup/korean-language-class/.
You should get the parent email and the "New sign-up" email, and see a row in the Sheet.
Delete the test row afterwards.

## Day to day
- **Payment arrives:** tick **Paid** on that row. The parent automatically gets a
  "Your spot is confirmed" email and Status changes to Confirmed.
- **Someone cancels:** set Status to `Cancelled`. Their spot opens up again on the form.
- **A slot fills up:** each time slot holds 3 children. Once 3 sign-ups are in (any
  status except Cancelled), the form shows that time as **Full**. It never shows how
  many spots are left.
- **Waivers** last 6 months. The **Waiver expires** column shows when each one runs out.

## Changing things
- Prices, dates, class sizes, e-Transfer email, payment window: edit `SETTINGS` or
  `CLASSES` at the top of the script.
- **After any script change:** Deploy > Manage deployments > pencil icon > Version:
  **New version** > Deploy. The URL stays the same.
- **New class:** add it to `CLASSES` in the script, then copy
  `signup/korean-language-class/` to a new folder (for example `signup/little-makers/`)
  and change the class details, the `classId` value and the time slots in its `index.html`.

## Limits (free Gmail account)
Google allows 100 emails a day from a script. Each sign-up sends 2 (parent + you); Paid ticks only make drafts, so that covers about 30 to 50 sign-ups a day.

## Unsubscribes
Parents can unsubscribe from Kencha House emails at **kenchahouse.ca/unsubscribe/** (linked
in every email footer). Each one is saved to a separate Google Sheet, **Kencha House
Unsubscribes**, and you get an email about it. Run `setupUnsubscribes()` once to make that
Sheet (the log shows its link; it also appears in Google Drive). Before sending a parent email,
leave out everyone in it, then tick **Removed from list**.

## "Spot confirmed" email
When you tick **Paid**, a branded confirmation email for that parent appears in Gmail **Drafts** (not sent). Check it and press Send. It includes the first class date, time,
location with Google Maps link, parking map, washroom, drop-off and what to bring, signed
"Kay from Kencha House". To see a sample, run `draftConfirmTest()`; it puts one in Drafts. The words are in `confirmEmailHtml_()` in the script. The parking map is
`email/parking-map.png` on the website.
