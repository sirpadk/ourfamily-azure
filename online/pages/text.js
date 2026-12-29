const words = {
  login: ["כניסה לאתר המשפחה", "Sign in to the family site"],
  email: ["כתובת מייל", "Email"],
  password: ["סיסמה", "Password"],
  remember: ["לזכור אותי במכשיר הזה ל־30 יום", "Remember me on this device for 30 days"],
  enter: ["כניסה", "Sign in"],
  toRequest: ["אין לי גישה, אני רוצה לבקש", "Request access"],
  toForgot: ["שכחתי סיסמה", "Forgot password"],
  toCode: ["קיבלתי קוד במייל", "I have a code"],
  toLogin: ["חזרה לכניסה", "Back to sign in"],
  request: ["בקשת גישה", "Request access"],
  requestHelp: [
    "בעל האתר בודק כל בקשה. אם היא תאושר, הוא ישלח קוד למייל שלך.",
    "The site owner reviews every request and, if it is approved, sends a code to your email.",
  ],
  name: ["שם מלא", "Full name"],
  about: ["מי אתם במשפחה? (לא חובה)", "Who are you in the family? (optional)"],
  aboutHelp: [
    "למשל: של מי אתם בן או בת, ומי הסבים שלכם. רק בעל האתר רואה את זה.",
    "For example, who your parents and grandparents are. Only the site owner sees this.",
  ],
  pictures: ["תמונות", "Pictures"],
  picturesWaiting: ["תמונות שממתינות לאישור: ", "Pictures waiting for approval: "],
  picturesNone: ["אין תמונות שממתינות. לכל התמונות", "No pictures are waiting. See all pictures"],
  changes: ["הצעות מהמשפחה", "Suggestions from the family"],
  changesWaiting: ["הצעות שממתינות לבדיקה: ", "Suggestions waiting for review: "],
  changesNone: ["אין הצעות שממתינות. לכל ההצעות", "Nothing is waiting. See all suggestions"],
  hidden: ["בקשות לא להופיע בעץ", "Requests not to appear in the tree"],
  hiddenWaiting: ["בקשות שמחכות להחלטה: ", "Requests waiting for a decision: "],
  hiddenNone: ["אין בקשות שמחכות. לדף הבקשות", "Nothing is waiting. See the requests page"],
  private: ["מוסתר בעץ", "Hidden in the tree"],
  privacy: ["פרטיות", "Privacy"],
  invite: ["הזמנת בני משפחה", "Invite family"],
  copyMessage: ["העתקת ההודעה", "Copy the message"],
  sendRequest: ["שליחת הבקשה", "Send request"],
  forgot: ["שכחתי סיסמה", "Forgot password"],
  forgotHelp: [
    "הבקשה תגיע לבעל האתר, והוא ישלח קוד חדש. עד אז הסיסמה הישנה ממשיכה לפעול.",
    "The site owner gets your request and sends a new code. Until then the old password still works.",
  ],
  askCode: ["בקשת קוד חדש", "Ask for a new code"],
  code: ["בחירת סיסמה", "Choose a password"],
  codeHelp: [
    "הקוד מהמייל תקף 60 דקות ופועל פעם אחת.",
    "The code from the email is valid for 60 minutes and works once.",
  ],
  oneTime: ["קוד בן 6 ספרות", "6-digit code"],
  newPassword: ["סיסמה חדשה, 12 תווים לפחות", "New password, at least 12 characters"],
  again: ["אותה סיסמה שוב", "The same password again"],
  savePassword: ["שמירת הסיסמה", "Save password"],
  newCode: ["צריך קוד חדש", "I need a new code"],
  sent: ["הבקשה נשלחה", "Request sent"],
  sentHelp: [
    "אם אפשר לטפל בה, יגיע אליך מייל מבעל האתר. האתר עצמו לא שולח מיילים.",
    "If it can be handled, the site owner will email you. The site itself sends no email.",
  ],
  saved: ["הסיסמה נשמרה", "Password saved"],
  savedHelp: ["עכשיו אפשר להיכנס עם המייל והסיסמה.", "You can now sign in with your email and password."],
  admin: ["ניהול גישה", "Manage access"],
  toSite: ["לאתר המשפחה", "Family site"],
  logout: ["יציאה", "Sign out"],
  tickets: ["קודים לשליחה", "Codes to send"],
  ticketsHelp: [
    "הקודים מוצגים רק עכשיו. האתר לא שולח מייל, צריך להעתיק ולשלוח.",
    "The codes are shown only now. The site sends no email, so copy and send them yourself.",
  ],
  pending: ["ממתינים לאישור", "Waiting for approval"],
  people: ["למי יש גישה", "Who has access"],
  nobody: ["אין אף אחד ברשימה.", "Nobody is on this list."],
  approve: ["אישור", "Approve"],
  reject: ["דחייה", "Reject"],
  remove: ["הסרה", "Remove"],
  fresh: ["קוד חדש", "New code"],
  copy: ["העתקת המייל", "Copy the mail"],
  copied: ["הועתק", "Copied"],
  access: ["בקשת גישה", "Access request"],
  reset: ["שכחתי סיסמה", "Forgot password"],
  nowhere: ["ארץ לא ידועה", "Country unknown"],
  isOwner: ["בעל האתר", "Site owner"],
  who: ["מי זה בעץ המשפחה", "Who this is in the family tree"],
  notLinked: ["לא מקושר לעץ, רואה רק שמות ושנים", "Not linked, sees only names and years"],
  isActive: ["יש סיסמה", "Has a password"],
  waiting: ["עדיין בלי סיסמה", "No password yet"],
  "code-open": ["קוד פעיל", "Code is open"],
  "code-expired": ["הקוד פג", "Code expired"],
  "code-locked": ["הקוד ננעל אחרי 5 ניסיונות", "Code locked after 5 tries"],
  sureRemove: ["להסיר את הגישה של ", "Remove access for "],
  sureReject: ["לדחות את הבקשה של ", "Reject the request from "],
  "error-login": ["המייל או הסיסמה לא נכונים.", "The email or password is wrong."],
  "error-code": [
    "הקוד לא נכון או שאינו תקף יותר. אחרי 5 ניסיונות שגויים צריך קוד חדש.",
    "The code is wrong or no longer valid. After 5 wrong tries you need a new one.",
  ],
  "error-password": ["צריך סיסמה של 12 עד 200 תווים.", "Use a password of 12 to 200 characters."],
  "error-again": ["שתי הסיסמאות לא זהות.", "The two passwords differ."],
  "error-input": ["צריך לבדוק את השם, המייל והתיאור.", "Check the name, email address and description."],
  "error-slow": ["היו יותר מדי ניסיונות. אפשר לנסות שוב מאוחר יותר.", "Too many attempts. Try again later."],
  "error-changed": ["הרשימה השתנתה. צריך לבדוק אותה שוב.", "The list has changed. Check it again."],
  "error-taken": ["חשבון אחר כבר מקושר לאדם הזה.", "Another account is already linked to this person."],
  "error-other": ["משהו השתבש ושום דבר לא נשמר. אפשר לנסות שוב.", "Something went wrong and nothing was saved. Try again."],
};
// The visitor's own choice first, then the language of the browser.
let hebrew = /^(he|iw)\b/i.test(navigator.language || "");
try {
  const saved = localStorage.getItem("family.language");
  if (saved) hebrew = saved !== "en";
} catch {}
export const t = (key) => words[key][hebrew ? 0 : 1];
export const locale = () => (hebrew ? "he" : "en");
export const problem = (key) => t(words["error-" + key] ? "error-" + key : "error-other");
export function speak(changed) {
  const button = document.getElementById("language");
  const show = () => {
    document.documentElement.lang = locale();
    document.documentElement.dir = hebrew ? "rtl" : "ltr";
    for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
    button.textContent = hebrew ? "English" : "עברית";
    button.lang = hebrew ? "en" : "he";
    changed();
  };
  button.onclick = () => {
    hebrew = !hebrew;
    try {
      localStorage.setItem("family.language", hebrew ? "he" : "en");
    } catch {}
    show();
  };
  show();
}
// Succeeds only when the server says that it saved.
export async function call(path, body) {
  let res, data;
  try {
    res = await fetch(
      "/api/" + path,
      body && {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Family": "1" },
        body: JSON.stringify(body),
      },
    );
    data = await res.json();
  } catch {
    throw Object.assign(Error("other"), { status: res?.status });
  }
  if (!res.ok) throw Object.assign(Error(data?.error || "other"), { status: res.status });
  return data;
}
