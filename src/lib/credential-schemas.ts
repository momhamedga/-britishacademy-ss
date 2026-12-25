import { z } from "zod";

export const CourseLinkSchema = z.discriminatedUnion("linkType", [
  z.object({ linkType: z.literal("course"), courseId: z.string().uuid() }),
  z.object({ linkType: z.literal("name"), courseName: z.string().trim().min(1).max(200) }),
  z.object({ linkType: z.literal("none") }),
]);

const HolderFieldsSchema = z.object({
  holderType: z.enum(["existing-student", "new-person"]),
  studentId: z.string().uuid().optional(),
  holderName: z.string().trim().min(1).max(200).optional(),
  holderInstitution: z.string().trim().max(200).nullable().optional(),
});

export const CredentialCodeSelectionSchema = z.object({
  codeMode: z.enum(["generate", "custom"]),
  customCode: z.string().trim().min(1).max(64).optional(),
});

export const CredentialHolderAndCodeSchema = HolderFieldsSchema.merge(CredentialCodeSelectionSchema).superRefine((data, context) => {
  if (data.holderType === "existing-student" && !data.studentId) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["studentId"], message: "Select a student." });
  }
  if (data.holderType === "existing-student" && data.holderName) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["holderName"], message: "Student details come from the selected account." });
  }
  if (data.holderType === "new-person" && data.studentId) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["studentId"], message: "A standalone holder cannot have a student account." });
  }
  if (data.holderType === "new-person" && !data.holderName) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["holderName"], message: "Enter the holder's name." });
  }
  if (data.codeMode === "custom" && !data.customCode) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["customCode"], message: "Enter a credential code." });
  }
  if (data.codeMode === "generate" && data.customCode !== undefined) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["customCode"], message: "Generated codes are assigned by the server." });
  }
});

export const CertificateIssueSchema = CredentialHolderAndCodeSchema.and(z.object({
  courseLink: CourseLinkSchema,
  certificateUrl: z.string().trim().url().nullable().optional(),
  certificateFile: z.custom<File>((value) => {
    if (typeof File === "undefined" || !(value instanceof File)) return false;
    return value.size > 0
      && value.size <= 4 * 1024 * 1024
      && ["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(value.type);
  }, "Choose a PDF, JPG, PNG, or WebP file no larger than 4 MB.").nullable().optional(),
  trainerName: z.string().trim().max(200).nullable().optional(),
  hours: z.number().positive().max(1000).nullable().optional(),
  result: z.string().trim().max(200).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  signatureName: z.string().trim().max(200).nullable().optional(),
}));

const MembershipPhotoSchema = z.custom<File>((value) => {
  if (typeof File === "undefined" || !(value instanceof File)) return false;
  return value.size > 0
    && value.size <= 4 * 1024 * 1024
    && ["image/jpeg", "image/png", "image/webp"].includes(value.type);
}, "Choose a JPG, PNG, or WebP photo no larger than 4 MB.");

export const MembershipCardIssueSchema = CredentialHolderAndCodeSchema.and(z.object({
  programme: z.string().trim().max(200).nullable().optional(),
  validityEnd: z.string().date().nullable().optional(),
  memberSince: z.string().date().nullable().optional(),
  photoFile: MembershipPhotoSchema.nullable().optional(),
}));

export const CredentialCodeUpdateSchema = z.object({
  kind: z.enum(["certificate", "membership-card"]),
  credentialId: z.string().trim().min(1).max(64),
  code: z.string().trim().min(1).max(64),
});

export const MembershipPhotoUpdateSchema = z.object({
  cardId: z.string().trim().min(1).max(64),
  photoFile: MembershipPhotoSchema,
});

export const MembershipPhotoRemoveSchema = z.object({
  cardId: z.string().trim().min(1).max(64),
});

const OptionalCertificateFileSchema = z.custom<File>((value) => {
  if (typeof File === "undefined" || !(value instanceof File)) return false;
  return value.size > 0
    && value.size <= 4 * 1024 * 1024
    && ["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(value.type);
}, "Choose a PDF, JPG, PNG, or WebP file no larger than 4 MB.").nullable().optional();

export const CertificateEditSchema = z.object({
  certificateId: z.string().trim().min(1).max(64),
  holderName: z.string().trim().max(200).nullable().optional(),
  courseName: z.string().trim().max(200).nullable().optional(),
  holderInstitution: z.string().trim().max(200).nullable().optional(),
  trainerName: z.string().trim().max(200).nullable().optional(),
  hours: z.number().positive().max(1000).nullable().optional(),
  result: z.string().trim().max(200).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  signatureName: z.string().trim().max(200).nullable().optional(),
  certificateFile: OptionalCertificateFileSchema,
});

export const MembershipCardEditSchema = z.object({
  cardId: z.string().trim().min(1).max(64),
  holderName: z.string().trim().max(200).nullable().optional(),
  holderInstitution: z.string().trim().max(200).nullable().optional(),
  programme: z.string().trim().max(200).nullable().optional(),
  memberSince: z.string().date().nullable().optional(),
  validityEnd: z.string().date().nullable().optional(),
  photoFile: MembershipPhotoSchema.nullable().optional(),
});
