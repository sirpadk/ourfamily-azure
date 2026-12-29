// The site sends nothing. The owner copies this text into a mail of their own.
export const minutes = 60;
export function mail(
  p: { name: string; email: string; reset: boolean },
  code: string,
  origin: string,
  language: "en" | "he",
) {
  if (language === "en")
    return {
      to: p.email,
      subject: "Your code for the family site",
      body: [
        "Hello " + p.name + ",",
        "",
        p.reset
          ? "Here is a new code to choose a password for the family site."
          : "Your request to join the family site has been approved.",
        "",
        "1. Open this address:",
        origin + "/#code",
        "2. Enter your email address:",
        p.email,
        "3. Enter the code:",
        code,
        "4. Choose a password of at least 12 characters.",
        "",
        "The code is valid for " +
          minutes +
          " minutes after the approval and works once. If it has expired, choose \"Forgot password\" on the site and I will send a new one.",
      ].join("\n"),
    };
  return {
    to: p.email,
    subject: "הקוד שלך לאתר המשפחה",
    body: [
      "שלום " + p.name + ",",
      "",
      p.reset
        ? "הנה קוד חדש לבחירת סיסמה לאתר המשפחה."
        : "הבקשה שלך להיכנס לאתר המשפחה אושרה.",
      "",
      "1. פותחים את הכתובת:",
      origin + "/#code",
      "2. מקלידים את כתובת המייל:",
      p.email,
      "3. מקלידים את הקוד:",
      code,
      "4. בוחרים סיסמה של 12 תווים לפחות.",
      "",
      "הקוד תקף " +
        minutes +
        " דקות מרגע האישור ופועל פעם אחת. אם הוא פג, לוחצים באתר על ״שכחתי סיסמה״ ואשלח קוד חדש.",
    ].join("\n"),
  };
}
