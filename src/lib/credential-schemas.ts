import { z } from "zod";

export const CourseLinkSchema = z.discriminatedUnion("linkType", [
  z.object({ linkType: z.literal("course"), courseId: z.string().uuid() }),
  z.object({ linkType: z.literal("name"), courseName: z.string().trim().min(1).max(200) }),
  z.object({ linkType: z.literal("none") }),
]);
