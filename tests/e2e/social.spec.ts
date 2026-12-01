import { expect, test } from "@playwright/test";
import { closeAll, newSignedInContext, openApp } from "./helpers";

/**
 * The whole social loop through the real UI, with two people side by side and
 * live updates over Server-Sent Events: add friend → accept → create group →
 * invite → accept → chat.
 */
test("two friends: request, accept, group, invite and live chat", async ({ browser }) => {
  test.setTimeout(150_000);
  const alex = await newSignedInContext(browser, "alex");
  const sam = await newSignedInContext(browser, "sam");
  const alexPage = await alex.context.newPage();
  const samPage = await sam.context.newPage();
  await openApp(alexPage);
  await openApp(samPage);

  // Alex adds Sam by username.
  await alexPage.getByTestId("friends-tab-add").click();
  await alexPage.getByTestId("add-friend-input").fill(`@${sam.user.username}`);
  await alexPage.getByTestId("add-friend-submit").click();
  await expect(alexPage.getByTestId("add-friend-result")).toHaveText(`Friend request sent to @${sam.user.username}.`);

  // Sam sees it arrive live and accepts.
  await samPage.getByTestId("friends-tab-pending").click();
  const request = samPage.getByTestId("request-incoming");
  await expect(request).toContainText(alex.user.name);
  await request.getByTestId("accept-request").click();

  // Both are friends; each sees the other online.
  await alexPage.getByTestId("friends-tab-online").click();
  await expect(alexPage.getByTestId("friend-row")).toContainText(sam.user.name);
  await samPage.getByTestId("friends-tab-all").click();
  await expect(samPage.getByTestId("friend-row")).toContainText("Online");

  // Alex creates a group and lands in #general.
  await alexPage.getByTestId("create-group-button").click();
  await alexPage.getByTestId("group-name-input").fill("Movie night");
  await alexPage.getByTestId("create-group-submit").click();
  await expect(alexPage.getByTestId("text-channel")).toBeVisible();
  await expect(alexPage.getByRole("heading", { name: "general" })).toBeVisible();

  // Alex invites Sam; Sam accepts from the invites tab.
  await alexPage.getByTestId("invite-button").click();
  const row = alexPage.locator(`[data-testid="invite-row"][data-username="${sam.user.username}"]`);
  await row.getByTestId("invite-friend").click();
  await expect(row).toContainText("Invited");
  await alexPage.keyboard.press("Escape");

  await samPage.getByTestId("friends-tab-invites").click();
  await expect(samPage.getByTestId("group-invite")).toContainText("Movie night");
  await samPage.getByTestId("accept-invite").click();
  await expect(samPage.getByTestId("text-channel")).toBeVisible();
  await expect(samPage.getByTestId("rail-group")).toHaveCount(1);

  // Live chat both ways.
  await alexPage.getByTestId("chat-input").fill("Popcorn ready?");
  await alexPage.getByTestId("chat-input").press("Enter");
  await expect(samPage.getByTestId("chat-message").filter({ hasText: "Popcorn ready?" })).toBeVisible();
  await samPage.getByTestId("chat-input").fill("Always 🍿");
  await samPage.getByTestId("chat-send").click();
  await expect(alexPage.getByTestId("chat-message").filter({ hasText: "Always 🍿" })).toBeVisible();

  // The member list shows both, online.
  await expect(alexPage.getByTestId("member-list")).toContainText(sam.user.name);

  // History survives a reload.
  await samPage.reload();
  await expect(samPage.getByTestId("chat-message")).toHaveCount(2);

  await closeAll(alex.context, sam.context);
});

test("leaving a group removes it, and the owner sees the member list update", async ({ browser }) => {
  const owner = await newSignedInContext(browser, "owner");
  const member = await newSignedInContext(browser, "member");
  await owner.context.request.post("/api/friends", { data: { username: member.user.username } });
  const { requests } = await (await member.context.request.get("/api/friends")).json();
  await member.context.request.patch(`/api/friends/${requests[0].id}`);
  const { group } = await (await owner.context.request.post("/api/groups", { data: { name: "Leavers" } })).json();
  await owner.context.request.post(`/api/groups/${group.id}/invites`, { data: { userId: member.user.id } });
  const { invites } = await (await member.context.request.get("/api/invites")).json();
  await member.context.request.post(`/api/invites/${invites[0].id}/accept`);

  const ownerPage = await owner.context.newPage();
  const memberPage = await member.context.newPage();
  await openApp(ownerPage, `/app/${group.id}`);
  await openApp(memberPage, `/app/${group.id}`);
  await expect(ownerPage.getByTestId("member-list")).toContainText(member.user.name);

  await memberPage.getByTestId("group-menu").click();
  await memberPage.getByTestId("leave-group-item").click();
  await memberPage.getByTestId("confirm-leave").click();
  await expect(memberPage).toHaveURL(/\/app$/);
  await expect(memberPage.getByTestId("rail-group")).toHaveCount(0);
  await expect(ownerPage.getByTestId("member-list")).not.toContainText(member.user.name);

  await closeAll(owner.context, member.context);
});
