export function validateNewPassword(password: string, confirmation: string) {
  if (!password.trim() || [...password].length < 15 || new TextEncoder().encode(password).length > 72) {
    return 'Enter at least 15 characters and at most 72 UTF-8 bytes.'
  }
  if (password !== confirmation) return 'The passwords do not match.'
  return ''
}
