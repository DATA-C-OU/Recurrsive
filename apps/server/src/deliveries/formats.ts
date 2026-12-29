/**
 * @module server/deliveries/formats
 *
 * What a webhook is sent, by who reads it: a system reads the event itself,
 * as JSON; people read a message, in the body the chat service their channel
 * is in documents for an incoming webhook. One table: a service is a row,
 * with how its addresses look and how it writes a message.
 *
 * What a message says comes from the repositories analyzed (a title names
 * their files and symbols), so nothing in it is markup to the service that
 * shows it: no mention, no link but the one to the dashboard.
 *
 * @packageDocumentation
 */

import { PRODUCT } from '#core';

/** What a person is told: what happened, a few lines about it, and where to read more. */
export interface Message {
  title: string;
  lines: readonly string[];
  /** The page of the dashboard about it; null when the server does not know where its dashboard is. */
  url: string | null;
}

/** The forms a delivery takes. */
export const WEBHOOK_FORMATS = ['json', 'slack', 'teams', 'google_chat', 'discord'] as const;
export type WebhookFormat = (typeof WEBHOOK_FORMATS)[number];

/** A chat service's incoming webhooks. */
interface ChatService {
  /** Its name, as people know it. */
  name: string;
  /** How the addresses it gives look, over the whole address. */
  address: RegExp;
  /** The body it documents for a message. */
  body(message: Message): unknown;
}

/** A line is cut where a channel would fold it: the page it links to has it whole. */
const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);
const LINE = 180;

/** A title and its lines as one text, for the services whose message is one: `*bold*`, and a link written `<address|words>`. */
function asText({ title, lines, url }: Message, plain: (text: string) => string): string {
  const head = plain(cut(title, LINE));
  return [url ? `*<${url}|${head}>*` : `*${head}*`, ...lines.map((line) => `• ${plain(cut(line, LINE))}`)].join('\n');
}

const inDiscord = (text: string): string => text.replace(/[\\*_~`|>#[\]()<]/g, '\\$&');

export const CHAT_SERVICES: Record<Exclude<WebhookFormat, 'json'>, ChatService> = {
  // https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/ and formatting-message-text: these three characters are escaped, and no other
  slack: {
    name: 'Slack',
    address: /^https:\/\/hooks\.slack(?:-gov)?\.com\/services\//i,
    body: (m) => ({ text: asText(m, (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')) }),
  },
  // https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/connectors-using: a card, which a Workflows webhook posts.
  // Its text runs hold no markup; a text block would read it
  teams: {
    name: 'Microsoft Teams',
    address: /^https:\/\/[^/]+(?:\.logic\.azure\.com|\.api\.powerplatform\.com|\.webhook\.office\.com)(?::\d+)?\//i,
    body: ({ title, lines, url }) => ({
      type: 'message',
      attachments: [{
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.2',
          body: [
            { type: 'RichTextBlock', inlines: [{ type: 'TextRun', text: cut(title, LINE), weight: 'Bolder', size: 'Medium' }] },
            ...lines.map((line) => ({ type: 'RichTextBlock', spacing: 'Small', inlines: [{ type: 'TextRun', text: cut(line, LINE) }] })),
          ],
          ...(url ? { actions: [{ type: 'Action.OpenUrl', title: `Open in ${PRODUCT.name}`, url }] } : {}),
        },
      }],
    }),
  },
  // https://developers.google.com/workspace/chat/format-messages: `<` begins a link or a mention, and it documents no way to escape it
  google_chat: {
    name: 'Google Chat',
    address: /^https:\/\/chat\.googleapis\.com\/v1\/spaces\//i,
    body: (m) => ({ text: asText(m, (text) => text.replace(/</g, '‹').replace(/>/g, '›')) }),
  },
  // https://docs.discord.com/developers/resources/webhook: at most 2,000 characters, and no mention is read
  discord: {
    name: 'Discord',
    address: /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\//i,
    body: ({ title, lines, url }) => {
      const head = inDiscord(cut(title, LINE));
      const text = [url ? `**[${head}](<${url}>)**` : `**${head}**`, ...lines.map((line) => `- ${inDiscord(cut(line, LINE))}`)].join('\n');
      return { content: cut(text, 2_000), allowed_mentions: { parse: [] } };
    },
  },
};

const isChat = (format: WebhookFormat): format is keyof typeof CHAT_SERVICES => format !== 'json';

/** The form for an address: that of the chat service it is one of, or JSON. */
export function formatFor(address: string): WebhookFormat {
  return WEBHOOK_FORMATS.find((format) => isChat(format) && CHAT_SERVICES[format].address.test(address)) ?? 'json';
}

/** Whether people read it, in a channel. */
export const readByPeople = isChat;

/** What a form is called: the service's name, or JSON. */
export const nameOf = (format: WebhookFormat): string => (isChat(format) ? CHAT_SERVICES[format].name : 'JSON');

/** The body of a delivery in a form: the payload itself for a system, the message for people. */
export function bodyIn(format: WebhookFormat, payload: unknown, message: Message): string {
  return JSON.stringify(isChat(format) ? CHAT_SERVICES[format].body(message) : payload);
}
