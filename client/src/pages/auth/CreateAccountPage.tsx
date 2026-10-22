import { AccountForm } from './AccountForm';

// Public self-registration. The server always assigns the STAFF role; existing
// staff can register themselves once the first administrator has been set up.
export function CreateAccountPage() {
  return <AccountForm mode="register" />;
}
