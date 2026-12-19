"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accounts, endSession, requestOrigin, requireUser } from "../auth.ts";

export async function signOut(): Promise<void> {
  await endSession();
  redirect("/sign-in");
}

export type InviteState = { link?: string; error?: string };

/** A new single-use invite link, shown once to the admin who made it. */
export async function createInvite(): Promise<InviteState> {
  const user = await requireUser();
  if (!user.isAdmin) return { error: "Only the archive’s admin can invite people." };
  const { code } = await accounts().createInvite(user);
  revalidatePath("/account");
  return { link: `${await requestOrigin()}/invite/${code}` };
}
