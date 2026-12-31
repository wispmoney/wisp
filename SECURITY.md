# Security policy

Wisp holds people's bank data, so a security problem in it matters to us.

## Reporting a vulnerability

Report it privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**, or go to https://github.com/wispmoney/wisp/security/advisories/new. This is the only channel. Don't open a public issue or pull request, and don't email the report.

Say what is affected, how to reproduce it and what an attacker could do with it. We acknowledge a report within 3 working days and keep you updated in the advisory until it is fixed.

## Scope

The code in this repository and the app at https://app.wispmoney.com. Test only against an account you created yourself, and never read, change or delete another person's data. Denial-of-service tests, spam and social engineering are out of scope.

The app serves the same contact at https://app.wispmoney.com/.well-known/security.txt. Its `Expires` is at most a year ahead; the web image test fails 30 days before it, so renew it then in `apps/web/public/.well-known/security.txt`. The public site's copy is built from that file.
