import type { Environment } from "./config.js";

export function createEmailTransport(environment: Environment) {
  const options = {
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: {
      user: environment.SMTP_USER,
      pass: environment.SMTP_APP_PASSWORD,
    },
  };

  let transportPromise: Promise<
    ReturnType<(typeof import("nodemailer"))["default"]["createTransport"]>
  > | null = null;

  const getTransport = () => {
    if (!transportPromise) {
      transportPromise = import("nodemailer").then(({ default: nodemailer }) =>
        nodemailer.createTransport(options),
      );
    }
    return transportPromise;
  };

  return {
    options,
    async verify() {
      const transporter = await getTransport();
      return transporter.verify();
    },
    async sendMail(message: {
      from: string;
      to: string;
      subject: string;
      text: string;
    }) {
      const transporter = await getTransport();
      return transporter.sendMail(message);
    },
  };
}
