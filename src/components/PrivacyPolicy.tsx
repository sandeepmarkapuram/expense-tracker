import type { ReactNode } from 'react';

const UPDATED = '31 December 2026';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const List = ({ children }: { children: ReactNode }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>;

const Link = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-emerald-700 underline">
    {children}
  </a>
);

export default function PrivacyPolicy() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-6 leading-relaxed text-slate-700">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">Privacy Policy</h1>
        <p className="text-sm text-slate-500">Expense Tracker. Last updated {UPDATED}.</p>
      </header>

      <Section title="Where your data is stored">
        <p>
          All your personal expense data is stored strictly in your own Google Drive, in a Google Sheet. This app has no
          backend database, and we do not receive or keep a copy of your expenses.
        </p>
      </Section>

      <Section title="Google account access">
        <List>
          <li>Your name, email address and profile picture, to sign you in and show who is signed in.</li>
          <li>
            The <code>drive.file</code> permission, which covers only files that this app creates or that you open with
            it. It cannot see the rest of your Drive.
          </li>
        </List>
        <p>The app does not sell your data, show ads or use analytics trackers.</p>
      </Section>

      <Section title="What is kept on your device">
        <p>
          Your browser's local storage holds your sign-in session, a copy of your settings and any AI API keys you enter.
          Signing out removes them from the device.
        </p>
      </Section>

      <Section title="Optional AI features">
        <p>
          Smart Boost AI (Google Gemini, Groq or OpenRouter) is off unless you are a Pro user and configure your own API
          key. Only then are these sent, directly from your device to the provider:
        </p>
        <List>
          <li>
            The text you type or speak into Smart Entry, together with your member names and bank account labels so it
            can be matched.
          </li>
          <li>Receipt images you choose to scan.</li>
        </List>
        <p>
          The provider handles this under its own terms and privacy policy, and free tiers may use it to improve their
          models. Without Pro or a key, text and receipts are read on your device.
        </p>
        <p>
          Your key stays on your device. If you choose "save the key in my sheet" (Gemini only), it is also stored in
          your Google Sheet, where anyone you share the sheet with can read it.
        </p>
      </Section>

      <Section title="Voice entry and hosting">
        <p>
          Voice-to-text is done by your browser, which may send audio to the browser maker. Google provides sign-in,
          Drive and Sheets. The app's files are served by Vercel, which may log standard request details such as your IP
          address.
        </p>
      </Section>

      <Section title="Delete your data or revoke access">
        <List>
          <li>
            Delete the sheet named "Expense Tracker - your name" from <Link href="https://drive.google.com">Google Drive</Link>,
            then empty the trash to remove it permanently.
          </li>
          <li>
            Remove this app's access in your{' '}
            <Link href="https://myaccount.google.com/permissions">Google Account permissions</Link>.
          </li>
          <li>Sign out in the app, or clear the site data in your browser, to remove what is on your device.</li>
        </List>
      </Section>

      <Section title="Changes">
        <p>Changes to this policy are published on this page with a new date.</p>
      </Section>

      <a href="/" className="inline-block text-emerald-700 underline">
        Back to the app
      </a>
    </main>
  );
}
