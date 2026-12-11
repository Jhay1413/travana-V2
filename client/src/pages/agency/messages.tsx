import { MessageCentrePage } from "@/features/message-centre";

/** /agency/messages. Manager roles only (the route guard decides). */
export default function AgencyMessagesRoute() {
  return <MessageCentrePage />;
}
