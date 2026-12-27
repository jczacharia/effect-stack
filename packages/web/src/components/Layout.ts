import type { SignedInUser } from "@app/domain/model";
import * as DateTime from "effect/DateTime";
import type { Html } from "effect/ui/html";
import { Button } from "@/components/ui/button";
import { personMay } from "@/lib/permissions";
import { AppRoute } from "@/routes";

const NavLink = <M>(h: Html.H<M>, href: string, label: string, active: boolean) =>
  h.a
    .attrs({ href, "aria-current": active ? "page" : undefined })
    .class(
      "rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-[current=page]:text-foreground",
      "outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
    )
    .children(label);

/** The bar at the top for someone who is signed in. */
export const Header = <M>(
  h: Html.H<M>,
  { route, user, onLogOut }: { route: AppRoute; user: SignedInUser; onLogOut: M },
) =>
  h.header.class("border-b").children(
    h.div
      .class("mx-auto flex min-h-14 max-w-3xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2")
      .children(
        h.nav
          .attr("aria-label", "Main")
          .class("-ml-2.5 flex items-center gap-1 text-sm")
          .children(
            NavLink(h, AppRoute.Home.href(), "Reports", AppRoute.guards.Home(route)),
            NavLink(h, AppRoute.Settings.href(), "Settings", AppRoute.guards.Settings(route)),
            personMay(user, { _tag: "ListPeople" }) &&
              NavLink(h, AppRoute.People.href(), "People", AppRoute.guards.People(route)),
          ),
        h.div
          .class("ml-auto flex min-w-0 items-center gap-3 text-sm")
          .children(
            h.span.class("truncate text-muted-foreground").children(user.name),
            Button(h, { onPress: onLogOut, variant: "outline", size: "sm" }).children("Log out"),
          ),
      ),
  );

export const pageClass = "mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10";

/** The start of every page: its heading, and what the page is for. */
export const PageTitle = <M>(h: Html.H<M>, title: string, description?: string) =>
  h.div
    .class("flex flex-col gap-1.5")
    .children(
      h.h1.class("text-2xl font-semibold tracking-tight").children(title),
      description !== undefined && h.p.class("text-sm text-muted-foreground").children(description),
    );

/** Holds the rows of a list. */
export const listClass = "divide-y rounded-xl border bg-card text-sm";

export const Loading = <M>(h: Html.H<M>) =>
  h.p.class("text-sm text-muted-foreground").attr("role", "status").children("Loading…");

/** A date, the way the reader's browser writes them. Give a `timeStyle` to show the time too. */
export const DateText = <M>(h: Html.H<M>, date: DateTime.Utc, timeStyle?: "short") =>
  h.time
    .attr("datetime", DateTime.formatIso(date))
    .children(DateTime.formatLocal(date, { dateStyle: "medium", timeStyle }));

/** What went wrong with the last thing someone tried. It is always there, so it gets read out. */
export const Alert = <M>(h: Html.H<M>, text: string) =>
  h.p.class("text-sm text-destructive empty:hidden").attr("role", "alert").children(text);
