// Payments belong to an active story branch. A purchase is a single bill for
// the original charge, even after several delivery events or a cancellation.
export const returned = (status) => ['已取消', '已退款', '退款成功', '退款完成', '退款已完成', '已全额退款', '全额退款成功'].includes(status);

export function wallet(p) {
    const { owner, timeline } = p;
    const opening = p.db.wallets?.find((x) => x.owner === owner)?.cents ?? 0;
    const rows = [...(timeline.chatPayments || timeline.payments).values()].filter(
        (e) => e.owner === owner && !e.recalled && [e.to, e.from].includes(owner),
    );
    for (const app of ['food', 'shop']) {
        for (const order of p.world.orders(app)) {
            const original = timeline.appItems.get(order.orderKey || order.id);
            if (
                original?.payment !== 'wallet' ||
                original.orderKey ||
                original.source ||
                original.owner !== owner ||
                original.from !== owner ||
                original.app !== app
            )
                continue;
            rows.push({
                ...original,
                format: 'purchase',
                to: original.store,
                note: [original.recipient, original.title].filter(Boolean).join(' · '),
                receipt: returned(order.status) ? 'refund' : 'accept',
            });
        }
    }
    const sequence = new Map(timeline.stream.map((e, i) => [e.id, i]));
    rows.reverse().sort((a, b) => b.ix - a.ix || (sequence.get(b.id) ?? -1) - (sequence.get(a.id) ?? -1));
    let income = 0,
        spent = 0;
    for (const e of rows) {
        if (e.receipt !== 'accept') continue;
        if (e.format !== 'purchase' && e.to === owner) income += e.cents;
        else spent += e.cents;
    }
    return { opening, rows, income, spent, balance: opening + income - spent };
}
