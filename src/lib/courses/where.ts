/**
 * "Not one of a course's sets", nor a lesson's deck. A course is a hundred-odd sets with its own
 * page; without this they fill the library, the Start here pickers and every
 * other list of "your sets", and the ones the learner made disappear.
 *
 * A PREFERENCE, never a guard: it narrows a list the caller has already scoped
 * with `userId` or `readableSetWhere`.
 */
export const NOT_A_COURSE_SET = { courseLesson: { is: null }, courseArchive: { is: null }, deckOfId: null } as const
