export class EventDto {
  session_id!: string;
  seq!: number;
  type!: string;
  ts!: string;
  received_at!: string;
  [key: string]: unknown;
}
