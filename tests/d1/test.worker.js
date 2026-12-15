// Real local D1 binding, without opening a development HTTP listener.
export default {
  async test(_controller, env) {
    const statements = JSON.parse(env.STATEMENTS);
    const results = await env.DB.batch(statements.map(({ sql, params }) => env.DB.prepare(sql).bind(...params)));
    console.log("D1_RESULT " + JSON.stringify(results));
  },
};
