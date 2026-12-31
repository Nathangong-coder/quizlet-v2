-- AlterTable
ALTER TABLE "Set" ADD COLUMN "deckOfId" TEXT;

-- CreateTable
CREATE TABLE "LessonCard" (
    "cardId" TEXT NOT NULL,
    "sectionId" TEXT,
    "key" TEXT NOT NULL,
    "textHash" TEXT NOT NULL,

    CONSTRAINT "LessonCard_pkey" PRIMARY KEY ("cardId")
);

-- CreateIndex
CREATE INDEX "LessonCard_sectionId_idx" ON "LessonCard"("sectionId");

-- CreateIndex
CREATE UNIQUE INDEX "Set_deckOfId_key" ON "Set"("deckOfId");

-- AddForeignKey
ALTER TABLE "Set" ADD CONSTRAINT "Set_deckOfId_fkey" FOREIGN KEY ("deckOfId") REFERENCES "Set"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonCard" ADD CONSTRAINT "LessonCard_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonCard" ADD CONSTRAINT "LessonCard_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "LessonSection"("id") ON DELETE SET NULL ON UPDATE CASCADE;
