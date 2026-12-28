import type { Env, Rpc } from './core.ts';

/** With the secret key that Supabase gives to its functions. */
const rpc: Rpc = async (name, args) => {
	const { default: apikey } = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as { default?: string };
	if (!apikey) throw new Error('no secret key');
	const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
		method: 'POST',
		headers: { apikey, 'Content-Type': 'application/json' },
		body: JSON.stringify(args),
	});
	if (!response.ok) throw new Error(`${name}: ${response.status}`);
	const text = await response.text();
	return text ? JSON.parse(text) : undefined;
};

export function serve(handle: (request: Request, env: Env, rpc: Rpc) => Promise<Response>): void {
	Deno.serve((request) => handle(request, Deno.env.toObject(), rpc));
}
