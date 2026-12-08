export function publicWebsiteUrl(input: string): URL | null {
  if (input.length > 180) return null;
  try {
    const url = new URL(input);
    const host = url.hostname;
    const dnsName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
    if (!input.startsWith("https://") || url.protocol !== "https:" || url.username || url.password || url.port || url.hash ||
        !dnsName.test(host) || /\.(?:local|localhost|internal|invalid|test|onion|arpa)$/.test(host)) return null;
    return url;
  } catch {
    return null;
  }
}
