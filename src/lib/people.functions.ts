import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { saveSchema } from "./people";

const proof = z.object({ ticket: z.string().uuid() }).strict();

export const getPeopleGate = createServerFn({ method: "POST" }).handler(
  async () => {
    const { gateState } = await import("./people.server");
    return gateState();
  },
);

export const unlockPeople = createServerFn({ method: "POST" })
  .validator(
    z
      .object({
        manager: z.string().uuid(),
        password: z.string().max(256),
        activation: z.string().trim().max(128).nullable(),
      })
      .strict(),
  )
  .handler(async ({ data }) => {
    const { authorizePeople } = await import("./people.server");
    return authorizePeople(data);
  });
export const lockPeople = createServerFn({ method: "POST" })
  .validator(proof)
  .handler(async ({ data }) => {
    const { revoke } = await import("./people.server");
    await revoke(data.ticket);
    return true;
  });
export const loadPeople = createServerFn({ method: "POST" })
  .validator(proof)
  .handler(async ({ data }) => {
    const { readPeople } = await import("./people.server");
    return readPeople(data.ticket);
  });
export const writePeople = createServerFn({ method: "POST" })
  .validator(z.object({ proof, change: saveSchema }).strict())
  .handler(async ({ data }) => {
    const { savePeople } = await import("./people.server");
    return savePeople(data.change, data.proof.ticket);
  });
