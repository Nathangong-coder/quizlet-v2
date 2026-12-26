-- AlterTable
ALTER TABLE "StudyNote" ADD COLUMN     "setId" TEXT;

-- AlterTable
ALTER TABLE "CourseLesson" ADD COLUMN     "sectionsHash" TEXT;

-- CreateTable
CREATE TABLE "LessonSection" (
    "id" TEXT NOT NULL,
    "setId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "example" JSONB,
    "checkQuestion" TEXT,
    "checkAnswer" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LessonSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SectionRead" (
    "userId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SectionRead_pkey" PRIMARY KEY ("userId","sectionId")
);

-- CreateTable
CREATE TABLE "CardLeftOut" (
    "userId" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardLeftOut_pkey" PRIMARY KEY ("userId","cardId")
);

-- CreateTable
CREATE TABLE "LessonLeftOut" (
    "userId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LessonLeftOut_pkey" PRIMARY KEY ("userId","lessonId")
);

-- CreateTable
CREATE TABLE "LearnerCard" (
    "cardId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "besideId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearnerCard_pkey" PRIMARY KEY ("cardId")
);

-- CreateIndex
CREATE INDEX "LessonSection_setId_position_idx" ON "LessonSection"("setId", "position");

-- CreateIndex
CREATE INDEX "SectionRead_sectionId_idx" ON "SectionRead"("sectionId");

-- CreateIndex
CREATE INDEX "CardLeftOut_cardId_idx" ON "CardLeftOut"("cardId");

-- CreateIndex
CREATE INDEX "LessonLeftOut_lessonId_idx" ON "LessonLeftOut"("lessonId");

-- CreateIndex
CREATE INDEX "LearnerCard_userId_besideId_idx" ON "LearnerCard"("userId", "besideId");

-- CreateIndex
CREATE INDEX "LearnerCard_besideId_idx" ON "LearnerCard"("besideId");

-- CreateIndex
CREATE UNIQUE INDEX "StudyNote_userId_setId_key" ON "StudyNote"("userId", "setId");

-- AddForeignKey
ALTER TABLE "StudyNote" ADD CONSTRAINT "StudyNote_setId_fkey" FOREIGN KEY ("setId") REFERENCES "Set"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonSection" ADD CONSTRAINT "LessonSection_setId_fkey" FOREIGN KEY ("setId") REFERENCES "Set"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionRead" ADD CONSTRAINT "SectionRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionRead" ADD CONSTRAINT "SectionRead_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "LessonSection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardLeftOut" ADD CONSTRAINT "CardLeftOut_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardLeftOut" ADD CONSTRAINT "CardLeftOut_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonLeftOut" ADD CONSTRAINT "LessonLeftOut_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonLeftOut" ADD CONSTRAINT "LessonLeftOut_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "CourseLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearnerCard" ADD CONSTRAINT "LearnerCard_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearnerCard" ADD CONSTRAINT "LearnerCard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearnerCard" ADD CONSTRAINT "LearnerCard_besideId_fkey" FOREIGN KEY ("besideId") REFERENCES "Set"("id") ON DELETE CASCADE ON UPDATE CASCADE;
