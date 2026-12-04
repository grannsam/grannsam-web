import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalUser } from "@/lib/portal/session";
import { portalSupabase } from "@/lib/portal/supabase";
import { markChatRead } from "@/lib/portal/chat-read";
import { signStored } from "@/lib/portal/storage";
import { formatDateTime } from "@/lib/portal/format";
import { Alert } from "../../Alert";
import { Avatar, AvatarStack, Icon } from "../../Icon";
import { sendChatMessage } from "../actions";
import { DELETED_SENTINEL, contextLabel } from "../chat";

export const dynamic = "force-dynamic";
export const metadata = { title: "Chatt" };

interface Row {
  id: string;
  created_at: string;
  sender_id: string | null;
  message: string | null;
  message_type: string | null;
  is_system_message: boolean | null;
  metadata: Record<string, unknown> | null;
  sender: { full_name: string | null; avatar_url: string | null; is_admin: boolean | null } | null;
}

export default async function ChatDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const user = await requirePortalUser();
  const supabase = await portalSupabase();

  const { data: chat, error: chatError } = await supabase
    .from("chats")
    .select("id, title, status, context_type, context_id, created_at")
    .eq("id", id)
    .maybeSingle();

  if (chatError) console.error("[portal] could not read the chat:", chatError);
  if (!chat) notFound();

  // Am I actually in this chat? chats_select lets a super admin see every chat, but messages_insert
  // needs a participant row — so without this an admin could open a thread and be refused on send
  // with no explanation. Read-only is an honest state; a compose box that cannot post is not.
  const { data: participation } = await supabase
    .from("chat_participants")
    .select("user_id, last_read_at")
    .eq("chat_id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  const canWrite = Boolean(participation);

  // Who else is in the room. The header used to name the thread and nothing more, which on a
  // support chat meant an admin could not tell whose problem they were about to answer.
  const { data: participantRows } = await supabase
    .from("chat_participants")
    .select("user_id, user:user_id (full_name, avatar_url, is_admin)")
    .eq("chat_id", id);
  const others = ((participantRows ?? []) as unknown as {
    user_id: string;
    user: { full_name: string | null; avatar_url: string | null; is_admin: boolean | null } | null;
  }[]).filter((row) => row.user_id !== user.id);

  const { data, error } = await supabase
    .from("messages")
    .select(
      `id, created_at, sender_id, message, message_type, is_system_message, metadata,
       sender:sender_id (full_name, avatar_url, is_admin)`,
    )
    .eq("chat_id", id)
    // Newest 400, then reversed for display. Ordering ascending with a limit would have fetched the
    // OLDEST 400 — on a long thread that shows the beginning of a conversation and hides the reply
    // the admin came to read, while still looking like a full chat.
    .order("created_at", { ascending: false })
    .limit(400);

  if (error) console.error("[portal] could not read messages:", error);
  const messages = ((data ?? []) as unknown as Row[]).slice().reverse();

  // Sign every image in one call rather than per message.
  const imagePaths = messages
    .map((m) => (m.metadata && typeof m.metadata.image_path === "string" ? m.metadata.image_path : null))
    .filter((p): p is string => Boolean(p));
  const signedByPath = new Map<string, string>();
  if (imagePaths.length > 0) {
    const { data: urls, error: signError } = await supabase.storage
      .from("chat-images")
      .createSignedUrls(imagePaths, 600);
    if (signError) console.error("[portal] could not sign chat images:", signError);
    for (const entry of urls ?? []) {
      if (entry.path && entry.signedUrl) signedByPath.set(entry.path, entry.signedUrl);
    }
  }

  const senderAvatars = await signStored("avatars", [
    ...messages.map((m) => m.sender?.avatar_url ?? null),
    ...others.map((row) => row.user?.avatar_url ?? null),
  ]);

  // Marking read is a write during a render, which is why the list links set prefetch={false}:
  // without that, hovering a row would mark it read. Opening the thread is the deliberate act.
  if (canWrite) await markChatRead(id, user.id);

  return (
    <>
      <Link className="back-link" href="/chattar">
        <Icon name="back" size={16} />
        Alla chattar
      </Link>

      <div className="page-head">
        <div style={{ display: "flex", gap: 16, alignItems: "center", minWidth: 0 }}>
          {others.length > 0 && (
            <AvatarStack
              on="surface"
              size={44}
              max={3}
              faces={others.map((row) => ({
                name: row.user?.full_name ?? null,
                src: row.user?.avatar_url ? (senderAvatars.get(row.user.avatar_url) ?? null) : null,
                admin: Boolean(row.user?.is_admin),
              }))}
            />
          )}
          <div style={{ minWidth: 0 }}>
            <h1>
              {chat.title ||
                (others.length === 1 ? others[0].user?.full_name : null) ||
                contextLabel(chat.context_type)}
            </h1>
            <p className="lede" style={{ margin: 0 }}>
              <span className="badge grey">{contextLabel(chat.context_type)}</span>
              {chat.status === "resolved" && <span className="badge grey">Arkiverad</span>}
              <span>{formatDateTime(chat.created_at)}</span>
            </p>
          </div>
        </div>
      </div>

      <Alert searchParams={query} />

      <div className="panel">
        {messages.length === 0 ? (
          <div className="empty" style={{ border: "none" }}>
            Inga meddelanden än.
          </div>
        ) : (
          <div className="chat-log">
            {messages.map((message) => {
              const mine = message.sender_id === user.id;
              const system = message.is_system_message || message.message_type === "system";
              const deleted = message.message === DELETED_SENTINEL;
              const path =
                message.metadata && typeof message.metadata.image_path === "string"
                  ? message.metadata.image_path
                  : null;
              const imageUrl = path ? signedByPath.get(path) : undefined;

              if (system) {
                return (
                  <div key={message.id} className="bubble system">
                    {deleted ? "Ett meddelande togs bort" : message.message}
                  </div>
                );
              }

              return (
                <div key={message.id} className={`bubble-row ${mine ? "mine" : "theirs"}`}>
                  {!mine && (
                    <Avatar
                      name={message.sender?.full_name ?? null}
                      src={
                        message.sender?.avatar_url
                          ? senderAvatars.get(message.sender.avatar_url)
                          : null
                      }
                      size={30}
                      admin={Boolean(message.sender?.is_admin)}
                    />
                  )}
                  <div className="bubble">
                  {!mine && <div className="who">{message.sender?.full_name ?? "Okänd"}</div>}
                  {deleted ? (
                    <div className="text attachment">Meddelandet togs bort</div>
                  ) : imageUrl ? (
                    <a href={imageUrl} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed
                          Supabase URL; next/image would need a per-project remote host allow-list. */}
                      <img src={imageUrl} alt="Bild i chatten" />
                    </a>
                  ) : message.message_type === "image" || message.message_type === "file" ? (
                    <div className="text attachment">
                      {message.message_type === "image" ? "Bild" : "Fil"} — kan inte visas här, öppna i appen
                    </div>
                  ) : (
                    <div className="text">{message.message}</div>
                  )}
                  <div className="at">{formatDateTime(message.created_at)}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {canWrite ? (
          <form action={sendChatMessage} className="chat-compose">
            <input type="hidden" name="chatId" value={chat.id} />
            <textarea
              name="message"
              required
              maxLength={4000}
              placeholder="Skriv ett svar…"
              aria-label="Meddelande"
            />
            <button type="submit" className="btn">
              <Icon name="send" size={17} />
              Skicka
            </button>
          </form>
        ) : (
          <div className="chat-compose" style={{ color: "var(--muted)", fontSize: 14 }}>
            Du är inte deltagare i den här chatten, så du kan läsa men inte svara.
          </div>
        )}
      </div>

      {messages.length >= 400 && (
        <div className="notice">
          <Icon name="clock" size={18} />
          <div>
            <strong>Visar de 400 senaste meddelandena</strong>
            Äldre meddelanden finns i appen. Portalen laddar inte hela historiken i en sida.
          </div>
        </div>
      )}
    </>
  );
}
