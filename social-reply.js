import { uid } from './engine.js';
import { interactionEvents } from './moments.js';

export function momentResponses(p, round, data) {
    const result = [];
    if (!round?.refs.size || !data?.length) return result;
    const fallback = round.refs.size === 1 ? round.refs.keys().next().value : '';
    for (const item of data) {
        for (const event of interactionEvents(item, p.me, p.main, fallback)) {
            const post = round.refs.get(event.postRef);
            if (post && p.timeline.moments.has(post))
                result.push({ id: uid(), ...event, post, source: true, time: p.time() });
        }
    }
    return result;
}
