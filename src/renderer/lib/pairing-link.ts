export function buildPairingLink({
  webUrl,
  apiUrl,
  token,
}: {
  webUrl: string;
  apiUrl: string;
  token: string;
}): string {
  return `${webUrl}/connect#api=${encodeURIComponent(apiUrl)}&token=${encodeURIComponent(token)}`;
}
