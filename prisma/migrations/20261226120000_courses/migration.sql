-- CreateTable
CREATE TABLE "Course" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "bankVersion" INTEGER,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" JSONB,
    "archiveSetId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseLesson" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "setId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "moduleTitle" TEXT NOT NULL,
    "moduleSummary" TEXT,
    "modulePosition" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "keyIdeas" TEXT[],

    CONSTRAINT "CourseLesson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardSource" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "parentExternalId" TEXT,
    "category" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "subtopic" TEXT,
    "difficulty" TEXT NOT NULL,
    "questionType" TEXT NOT NULL,
    "core" BOOLEAN NOT NULL DEFAULT false,
    "answerKind" TEXT NOT NULL DEFAULT 'answer',
    "variants" TEXT[],
    "refs" JSONB,
    "banks" TEXT[],
    "tags" TEXT[],
    "termHash" TEXT NOT NULL,
    "answerHash" TEXT NOT NULL,
    "labelsEditedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardResponse" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardResponse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Course_archiveSetId_key" ON "Course"("archiveSetId");

-- CreateIndex
CREATE UNIQUE INDEX "Course_userId_key_key" ON "Course"("userId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "CourseLesson_setId_key" ON "CourseLesson"("setId");

-- CreateIndex
CREATE UNIQUE INDEX "CourseLesson_courseId_key_key" ON "CourseLesson"("courseId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "CardSource_cardId_key" ON "CardSource"("cardId");

-- CreateIndex
CREATE INDEX "CardSource_courseId_topic_idx" ON "CardSource"("courseId", "topic");

-- CreateIndex
CREATE UNIQUE INDEX "CardSource_courseId_externalId_key" ON "CardSource"("courseId", "externalId");

-- CreateIndex
CREATE INDEX "CardResponse_cardId_idx" ON "CardResponse"("cardId");

-- CreateIndex
CREATE UNIQUE INDEX "CardResponse_userId_cardId_key" ON "CardResponse"("userId", "cardId");

-- AddForeignKey
ALTER TABLE "Course" ADD CONSTRAINT "Course_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Course" ADD CONSTRAINT "Course_archiveSetId_fkey" FOREIGN KEY ("archiveSetId") REFERENCES "Set"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseLesson" ADD CONSTRAINT "CourseLesson_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseLesson" ADD CONSTRAINT "CourseLesson_setId_fkey" FOREIGN KEY ("setId") REFERENCES "Set"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardSource" ADD CONSTRAINT "CardSource_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardSource" ADD CONSTRAINT "CardSource_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardResponse" ADD CONSTRAINT "CardResponse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardResponse" ADD CONSTRAINT "CardResponse_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

