// Types minimaux de nodemailer (envoi des codes de double authentification par SMTP).
declare module "nodemailer" {
  interface Address {
    name: string;
    address: string;
  }
  interface SendMailOptions {
    from: string | Address;
    to: string;
    subject: string;
    text: string;
  }
  interface Transporter {
    sendMail(options: SendMailOptions): Promise<unknown>;
    close(): void;
  }
  export function createTransport(options: {
    host: string;
    port: number;
    secure: boolean;
    auth: { user: string; pass: string };
    connectionTimeout?: number;
    socketTimeout?: number;
  }): Transporter;
}
