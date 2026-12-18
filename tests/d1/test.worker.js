// Real local D1 binding, without opening a development HTTP listener.
export default {
  async test(_controller, env) {
    const { batch, parallel } = JSON.parse(env.STATEMENTS);
    const execute = (statements) => env.DB.batch(statements.map(({ sql, params }) => env.DB.prepare(sql).bind(...params)));
    const results = parallel ? await Promise.all(parallel.map(async (statements) => {
      try { return { ok: true, results: await execute(statements) }; }
      catch { return { ok: false }; }
    })) : await execute(batch);
    console.log("D1_RESULT " + JSON.stringify(results));
  },
};
