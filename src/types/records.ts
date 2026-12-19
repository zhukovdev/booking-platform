import { HallId, SeatingFormat } from "@/data/halls";

export type BookingStatus = "pending" | "confirmed" | "cancelled";

export interface BookingRecord {
  id: string;
  hallId: HallId;
  date: string;
  startTime: string;
  hours: number;
  guests: number;
  seating: SeatingFormat;
  addons: string[];
  printItems: string[];
  payerType: "individual" | "company";
  inn: string | null;
  companyName: string | null;
  customerName: string;
  customerPhone: string;
  contactMethod: "telegram" | "whatsapp" | "call";
  totalRub: number;
  status: BookingStatus;
  eventSlug: string | null;
  createdAt: string;
  /** Номер заявки целиком (несколько блоков сетов = несколько строк с общим groupId) */
  groupId?: string | null;
  /** ID события в Google Календаре (зеркало подтверждённой брони) */
  googleEventId?: string | null;
  /** Откуда пришла бронь: сайт или ручное закрытие слота в /admin */
  source?: "site" | "manual";
  confirmedAt?: string | null;
  confirmedBy?: string | null;
  cancelledAt?: string | null;
  cancelledBy?: string | null;
}

export interface ManualBlockRecord {
  id: number;
  hallId: HallId;
  date: string;
  startHour: number;
  endHour: number;
  note: string;
  createdAt: string;
}

export interface ProposalLogRecord {
  id?: string;
  hallId: HallId;
  eventDate: string;
  startTime: string;
  hours: number;
  guests: number;
  seating: SeatingFormat;
  addons: string[];
  printItems: string[];
  payerType: "individual" | "company";
  inn: string | null;
  companyName: string | null;
  totalRub: number;
  createdAt?: string;
}

export interface GuestEventRecord {
  slug: string;
  bookingId: string | null;
  title: string;
  hallId: HallId;
  eventDate: string;
  startTime: string;
  endTime: string;
  organizerNote: string | null;
  createdAt: string;
}

export interface VipOfferRecord {
  slug: string;
  clientName: string;
  hallId: HallId;
  durationLabel: string;
  customPriceRub: number;
  comment: string | null;
  validUntil: string;
  status: "sent" | "accepted";
  clientContact: string | null;
  acceptedAt: string | null;
  createdAt: string;
}
