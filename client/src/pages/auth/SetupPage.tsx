import { AccountForm } from './AccountForm';

// One-time bootstrap screen. SetupGate only renders this while the API reports
// zero users; the same form becomes ordinary self-registration afterward.
export function SetupPage() {
  return <AccountForm mode="setup" />;
}
