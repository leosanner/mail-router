import type { ReceivingStatus, SendingStatus } from "../../shared/api-types";
import type { MessageKey } from "../i18n/catalogues";

export function sendingStatusKey(status: SendingStatus): MessageKey {
  switch (status) {
    case "active":
      return "domains.status.active";
    case "pending":
      return "domains.status.pending";
    case "failed":
      return "domains.status.failed";
    case "not_set_up":
      return "domains.status.not_set_up";
  }
}

export function receivingStatusKey(status: ReceivingStatus): MessageKey {
  switch (status) {
    case "active":
      return "domains.status.active";
    case "needs_attention":
      return "domains.status.needs_attention";
    case "not_set_up":
      return "domains.status.not_set_up";
  }
}
