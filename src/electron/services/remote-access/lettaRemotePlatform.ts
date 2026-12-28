export function supportsLettaRemote(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'darwin' || platform === 'win32' || platform === 'linux';
}

export function validLettaRemoteName(name: string): boolean {
  return Boolean(name.trim()) && name.length <= 80 && !Array.from(name).some(char => {
    const value = char.charCodeAt(0);
    return value < 32 || value === 127;
  });
}
