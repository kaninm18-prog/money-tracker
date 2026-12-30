# Changelog

One line per change the user would notice. Newest first.

## 2026-12-30
- Salary: a deduction or a company-paid benefit can now name a loan in Wealth Planner (in the salary's settings, under the line). Each pay day those rows are sent to Wealth Planner, where they pre-fill that loan's monthly card with what payroll actually paid (the installment, and the interest the company pays). Nothing changes in your balances here. Needs the backend redeployed (it deploys from `main` automatically).

## 2026-12-28
- Income form: the account is now on the left and **Category** on the right, like the expense form.

## 2026-12-26
- Expense form: **Account** is now on the left and **Category** on the right.

## 2026-12-24
- Salary: a line can now be **Extra income** (paid with your salary) or a **Company-paid benefit** (the company pays it for you but it counts as your income, like housing loan interest: it is added as income and taken off again, so your bank balance doesn't move). Leave any line's amount **blank** in Settings → Salary when it changes every month: the pay-day card then waits until you fill it in. Needs the backend redeployed (it deploys from `main` automatically).
- Adding an expense or income: the form is much shorter. **Category** and **Account** are now two fields side by side; tap one to pick in its own window (categories as icon cards, accounts as a list). For expenses, the accounts you used most in the last 90 days are at the top.

## 2026-12-23
- **Salary with deductions.** Set it up once in Settings → **Salary**: the account it's paid into, the pay day, the gross salary and what is taken off it (social security, tax, provident fund, and your own lines such as a co-op or loan). On pay day the dashboard shows **💼 Salary to add** with every number filled in and the **net to your bank**, to check against what arrived. Change any number, add a one-off line (overtime, a bonus, another deduction), then tap **Add**: the gross salary is added as income and each deduction as its own entry, all on the same day and account, so the balance moves by exactly the net. Tick **Use these amounts from now on** when your pay changes. **No salary this month** passes a pay day. Deductions are not spending: they stay out of the expense total, budgets, the spending trend and categories, and show in the year review on their own (handy at tax time). The month's Net and the year's surplus are after them, and the savings rate is of your take-home pay. Tap a deduction in Transactions to change or delete it. Your past salary entries stay as they are. Needs the backend redeployed (it deploys from `main` automatically).

## 2026-12-22
- Laptop layout, step 2: on a wide screen, **Transactions** shows its filters (type, search, accounts) in a column on the left with the list beside them; **Accounts** shows the net-worth chart on the left with your accounts beside it; **Projects** shows projects and installment plans as cards, two per row. On a phone nothing changes.
- Laptop layout, step 1: on a wide screen (900 px and up) the app uses the room. The content is up to 1120 px wide, the dashboard shows its cards in two columns, the account cards line up in rows, forms and the year review open as windows in the middle, and the menu is a compact bar at the bottom centre. Charts are drawn wider instead of stretched, so their text stays a normal size. On a phone nothing changes.
- Tap a category (on the dashboard, or in the year review) to see everything spent in it: this month against your usual month (average of up to the last 12 months), the last 12 months as bars, the total per month, and every expense across all months, newest first (tap one to edit it). Project expenses are listed and marked but, like on the dashboard, not counted in the numbers. Needs the backend redeployed (it deploys from `main` automatically).
- Fix: on a laptop, the Spending Trend card could flicker non-stop when the mouse rested on a bar (a month's line wrapped, which moved the chart out from under the mouse and back). Its lines now stay one line each.

## 2026-12-21
- Recurring expenses whose amount changes every month (like the electricity bill): in Settings → Recurring expenses, switch on **Amount changes each time**. Nothing is added by itself; on the due date the dashboard shows **🧾 Bills to enter** with an amount box: type the amount and tap **Add**, and it becomes the expense (with the category, account and note you set). **No bill this month** passes a month. Missed months wait their turn, oldest first. Upcoming Bills shows these with the last amount (~฿) as a guide. Needs the backend redeployed (it deploys from `main` automatically).

## 2026-12-18
- **Face ID:** Settings → Security → **Turn on Face ID**, enter your PIN, then tap **Face ID**. From then on the lock screen asks for Face ID by itself (or tap **🙂 Face ID**); your PIN keeps working. It is as safe as the PIN: Face ID unlocks your PIN, which stays encrypted on this device and is never stored readable. Needs an iPhone or iPad with iOS / iPadOS 18.4 or newer; elsewhere the app says it can't and the PIN works as before. Changing the PIN turns Face ID off (turn it on again); "Forgot PIN?" removes it with everything else.
- Behind the scenes: the browser checks now run on GitHub for every change, and the projects code is split into smaller files. No visible change.

## 2026-11-27
- Projects: open a project and tap **✓ Mark as completed** to hide its card. **Show completed** at the bottom of the list brings completed ones back (greyed, with the date), and **↩ Reopen project** undoes it. Completed projects aren't offered when you add an expense, but an expense already in one keeps its project when you edit it. Nothing about money changes: the spending stays in every total and report. Needs the backend redeployed (it deploys from `main` automatically).

## 2026-11-26
- Settings → Backup & automation has a **Refresh exchange rates** button again (it was in the Holdings section, which moved to the Wealth Planner). Rates still update by themselves every morning.
- Investments moved out: Money Tracker no longer has its own Holdings, trading journal or portfolio screens, the "Asset / Investment" button, or the Investments dashboard view. They live in the Wealth Planner; link a broker to an account to see its value here. Net worth is now accounts + what people owe you. Old investment rows stay in the hidden tabs of your Sheet, unused. Needs the backend redeployed (it deploys from `main` automatically).
- Projects: tap a project to see everything spent on it, across all months: the total against the budget, a breakdown by category and by month, and every expense (tap one to edit it). Needs the backend redeployed (it deploys from `main` automatically).
- Account groups: a group of only credit cards now shows its subtotal like the cards do ("Owed ฿3,700"). A mixed group in debt keeps the minus sign.
- Group names match without regard to capitals or extra spaces: "Travel", "travel " and "TRAVEL" are one group, shown with the spelling used first. Renaming a group renames every spelling of it. Needs the backend redeployed (it deploys from `main` automatically).

## 2026-11-25
- Account groups: the Accounts page shows your accounts under group headings, each with a ฿ subtotal and a count; tap a heading to collapse or expand it. Set an account's group in its form (it starts as Bank accounts, Credit cards, Cash & wallets or Investments, from the type), and rename a group with ✏️ in Edit mode. Grouping is display only: no total changes. Dashboard account cards follow the same order. Needs the backend redeployed (it deploys from `main` automatically).

## 2026-11-24
- PIN lock: the app now asks for a 6-digit PIN every time it opens and after 5 minutes in the background. The first time after this update you set the PIN. Your access token and the data saved on this device (offline copy, unsent entries) are encrypted with it. Settings → Security has Change PIN and Lock now. After 5 wrong PINs there is a growing wait; after 10, or with "Forgot PIN?", this device's saved data is erased and you connect again (your Google Sheet is not touched).

## 2026-11-22
- Accounts can be linked to the Wealth Planner: a linked investment account shows the value the Wealth Planner reports (with its date, and a warning when it can't be reached), and its dividends appear in Income. Nothing changes until you link an account.
- Updating Money Tracker no longer wipes the Wealth Planner's offline copy (both apps share one web address).
- Settings shows the app version at the bottom, so you can check the phone has the latest update.
- Lint (ESLint) and tests run on every push; an error stops the backend deploy.
- Backend split into feature files under `src/`; tests added for balances, currencies, transfers and receivables.
- Fix: deleting the only repayment of a settled receivable now reopens it.
- Backend deploys automatically from GitHub (same web-app URL, backup of the previous version kept).
