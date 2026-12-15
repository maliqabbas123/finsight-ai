// Real local D1 binding, without opening a development HTTP listener.
export default {
  async test(_controller, env) {
    const statements = JSON.parse(env.STATEMENTS);
    const results = await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));
    console.log("D1_RESULT " + JSON.stringify(results.map((result) => result.results)));
  },
};
