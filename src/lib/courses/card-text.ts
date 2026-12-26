import { Prisma } from '@prisma/client'

/**
 * Replace the text on one side of a card. A card saved in the set builder also
 * carries its text as content blocks, which the pages prefer over the column,
 * so both must change or the edit is invisible. Pictures on that side stay.
 *
 * The caller owns authorization and the transaction.
 */
export async function rewriteCardSide(
  tx: Prisma.TransactionClient,
  cardId: string,
  side: 'term' | 'definition',
  text: string,
): Promise<void> {
  await tx.card.update({
    where: { id: cardId },
    // Key points and topics written from the old wording are now stale.
    data: { [side]: text, klpStatus: 'pending', kltStatus: 'pending' },
  })
  const blocks = await tx.cardContentBlock.findMany({
    where: { cardId, side, type: 'text' },
    orderBy: { position: 'asc' },
    select: { id: true },
  })
  if (blocks.length === 0) return
  await tx.cardContentBlock.update({
    where: { id: blocks[0].id },
    data: { text, marks: Prisma.DbNull, listType: null, indent: 0 },
  })
  await tx.cardContentBlock.deleteMany({ where: { id: { in: blocks.slice(1).map((b) => b.id) } } })
}
