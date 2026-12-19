import { createServerFn } from "@tanstack/react-start";
import { saveSchema } from "./people";

export const loadPeople = createServerFn({ method: "POST" }).handler(
  async () => {
    const { readPeople } = await import("./people.server");
    return readPeople();
  },
);
export const writePeople = createServerFn({ method: "POST" })
  .validator(saveSchema)
  .handler(async ({ data }) => {
    const { savePeople } = await import("./people.server");
    return savePeople(data);
  });
