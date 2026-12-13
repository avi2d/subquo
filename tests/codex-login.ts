export function accessToken(claims: object) {
  return "example." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".example"
}

export function piLogin(accountId: string) {
  return {
    type: "oauth", accountId, expires: Date.now() + 60000, refresh: crypto.randomUUID(),
    access: accessToken({ "https://api.openai.com/auth": { chatgpt_account_id: accountId } }),
  }
}
