import { Rpc } from "@opencode/plugin/rpc"

const text = { type: "string" }
function object(properties) {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false }
}
const empty = object({})
const method = (input, output) => ({ input, output, errors: { failed: empty } })
export const GitHub = Rpc.define({
  id: "open-from-github",
  methods: {
    catalog: method(empty, object({ names: { type: "array", items: text } })),
    root: method(empty, object({ directory: text })),
    browse: method(object({ directory: text }), object({
      directory: text, parent: text, writable: { type: "boolean" },
      children: { type: "array", items: object({ name: text, path: text }) },
    })),
    setRoot: method(object({ directory: text }), object({ directory: text })),
    createDirectory: method(object({ directory: text, name: text }), object({ directory: text })),
    open: method(object({ repo: text, directory: text }), object({ job: text })),
    status: method(object({ job: text }), object({ stage: text, message: text, directory: text })),
  },
  events: {},
})
