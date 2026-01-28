// Minimal JWT encoding for testing
// This matches React's vendored jwt-encode implementation
export function jwtEncode(payload: any, secret: string): string {
	const header = { alg: 'HS256', typ: 'JWT' };

	const base64UrlEncode = (str: string): string => {
		return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
	};
	const headerEncoded = base64UrlEncode(JSON.stringify(header));
	const payloadEncoded = base64UrlEncode(JSON.stringify(payload));

	// For testing, we don't need real HMAC signing
	const signature = base64UrlEncode(secret);

	return `${headerEncoded}.${payloadEncoded}.${signature}`;
}
