using Workerd = import "/workerd/workerd.capnp";

const testConfig :Workerd.Config = (
  services = [
    (name = "ledger-test", worker = (
      compatibilityDate = "2026-12-07",
      modules = [(name = "test.js", esModule = embed "test.worker.js")],
      bindings = [
        (name = "STATEMENTS", text = embed "statements.json"),
        (name = "DB", wrapped = (
          moduleName = "cloudflare-internal:d1-api",
          innerBindings = [(name = "fetcher", service = (
            name = "d1", props = (json = "{\"database\":\"finsight-test\"}")
          ))]
        ))
      ]
    )),
    (name = "d1", worker = (
      compatibilityDate = "2026-12-07",
      modules = [(name = "d1.js", bundled = "/workerd/d1.js")],
      durableObjectNamespaces = [(className = "D1Database", uniqueKey = "finsight-test", enableSql = true)],
      durableObjectStorage = (localDisk = "disk"),
      bindings = [(name = "DATABASE", durableObjectNamespace = "D1Database")]
    )),
    (name = "disk", disk = (path = "state", writable = true))
  ]
);
