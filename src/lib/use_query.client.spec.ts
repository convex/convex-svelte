import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Value } from 'convex/values';

// ---------------------------------------------------------------------------
// Tests for useQuery against a fake ConvexClient that the tests answer by hand.
//
// An answer equal to the stored result (a primitive such as `25`) leaves
// `state.result` unchanged, so it must still make useQuery read the client's
// cache again (issue #72).
// ---------------------------------------------------------------------------

const fake = vi.hoisted(() => {
	type Listener = { args: Record<string, Value>; onAnswer: (value: Value) => void };
	const listeners = new Set<Listener>();
	const cache = new Map<string, Value>();
	const key = (args: Record<string, Value>) => JSON.stringify(args);
	const stats = { subscriptions: 0 };
	let answersSynchronously = false;

	const client = {
		closed: false,
		disabled: false,
		onUpdate(_query: unknown, args: Record<string, Value>, onAnswer: (value: Value) => void) {
			const listener = { args, onAnswer };
			listeners.add(listener);
			stats.subscriptions++;
			const cached = cache.get(key(args));
			if (answersSynchronously && cached !== undefined) onAnswer(cached);
			return () => listeners.delete(listener);
		},
		client: {
			localQueryResult: (_name: string, args: Record<string, Value>) => cache.get(key(args))
		}
	};

	return {
		client,
		stats,
		/** Call new listeners inside `onUpdate`, which ConvexClient itself never does. */
		answerSynchronously() {
			answersSynchronously = true;
		},
		/** Deliver an answer the way ConvexClient does: cache it, then call the listeners. */
		answer(args: Record<string, Value>, value: Value) {
			cache.set(key(args), value);
			for (const listener of listeners) {
				if (key(listener.args) === key(args)) listener.onAnswer(value);
			}
		},
		reset() {
			listeners.clear();
			cache.clear();
			stats.subscriptions = 0;
			answersSynchronously = false;
		}
	};
});

vi.mock('svelte', async (importOriginal) => ({
	...(await importOriginal<typeof import('svelte')>()),
	getContext: () => fake.client
}));

const { flushSync } = await import('svelte');
const { runUseQuery } = await import('./use_query.spec.svelte.js');

let destroy: (() => void) | undefined;

afterEach(() => {
	destroy?.();
	destroy = undefined;
	fake.reset();
});

describe('useQuery with an answer equal to the stored result', () => {
	it.each([25, 0, null, true, false, 'owner', ''])(
		'shows the answer %j for new args when it equals the previous answer',
		(value) => {
			const query = runUseQuery({ search: '' });
			destroy = query.destroy;
			flushSync();
			fake.answer({ search: '' }, value);
			flushSync();
			expect(query.result.data).toBe(value);

			query.input.search = 'x';
			flushSync();
			expect(query.result.isLoading).toBe(true);

			fake.answer({ search: 'x' }, value);
			flushSync();
			expect(query.result.isLoading).toBe(false);
			expect(query.result.data).toBe(value);
		}
	);

	it('shows the first answer when initialData turned undefined and the answer equals it', () => {
		const query = runUseQuery({ search: '', initialData: 'owner' });
		destroy = query.destroy;
		flushSync();
		expect(query.result.data).toBe('owner');

		query.input.initialData = undefined;
		flushSync();
		expect(query.result.isLoading).toBe(true);

		fake.answer({ search: '' }, 'owner');
		flushSync();
		expect(query.result.isLoading).toBe(false);
		expect(query.result.data).toBe('owner');
	});

	it('subscribes once when the client answers synchronously', () => {
		fake.answer({ search: '' }, 25);
		fake.answerSynchronously();
		const query = runUseQuery({ search: '' });
		destroy = query.destroy;
		flushSync();
		expect(fake.stats.subscriptions).toBe(1);
		expect(query.result.data).toBe(25);
	});
});

describe('useQuery with initialData', () => {
	it.each([25, 0, null, true, false, 'owner', ''])(
		'shows the initialData %j until the first answer',
		(initialData) => {
			const query = runUseQuery({ search: '', initialData });
			destroy = query.destroy;
			flushSync();
			expect(query.result.isLoading).toBe(false);
			expect(query.result.data).toBe(initialData);

			fake.answer({ search: '' }, 'live');
			flushSync();
			expect(query.result.data).toBe('live');
		}
	);
});

describe('useQuery with keepPreviousData', () => {
	it.each([25, 0, null, true, false, 'owner', ''])(
		'keeps the previous result %j while new args load',
		(previous) => {
			const query = runUseQuery({ search: '', keepPreviousData: true });
			destroy = query.destroy;
			flushSync();
			fake.answer({ search: '' }, previous);
			flushSync();

			query.input.search = 'x';
			flushSync();
			expect(query.result.data).toBe(previous);
			expect(query.result.isLoading).toBe(false);
			expect(query.result.isStale).toBe(true);

			fake.answer({ search: 'x' }, 'live');
			flushSync();
			expect(query.result.data).toBe('live');
			expect(query.result.isStale).toBe(false);
		}
	);
});
