const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('')
export const sha256 = async (b: ArrayBuffer) => hex(await crypto.subtle.digest('SHA-256', b))
/** GitHub'ın dosya listesinde verdiği özet. */
export const gitSha = async (b: Blob) => hex(await crypto.subtle.digest('SHA-1', await new Blob([`blob ${b.size}\0`, b]).arrayBuffer()))
