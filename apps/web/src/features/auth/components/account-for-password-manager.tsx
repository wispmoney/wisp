export const AccountForPasswordManager = ({email}: {email: string}) => (
  <input type='text' name='username' autoComplete='username' value={email} readOnly hidden />
);
