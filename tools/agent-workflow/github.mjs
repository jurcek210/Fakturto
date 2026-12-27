import { execFileSync } from "node:child_process";

export function requireData(ok, reason = "invalid-response") {
  if (!ok) throw new Error(reason);
}

export function gh(args, input, token) {
  try {
    return JSON.parse(
      execFileSync("gh", ["api", "--hostname", "github.com", ...args], {
        input,
        env: token ? { ...process.env, GH_TOKEN: token } : process.env,
        encoding: "utf8",
        timeout: 30000,
        maxBuffer: 8 * 1024 * 1024,
        stdio: ["pipe", "pipe", "pipe"],
      }),
    );
  } catch {
    throw new Error("github-request-failed");
  }
}

const transport = {
  query(query, variables) {
    return gh(
      ["graphql", "--input", "-"],
      JSON.stringify({ query, variables }),
    );
  },
  files(repo, number, page) {
    return gh([
      "--method",
      "GET",
      "repos/" + repo + "/pulls/" + number + "/files?per_page=100&page=" + page,
      "--jq",
      'map({filename,status} + (if has("previous_filename") then {previous_filename} else {} end))',
    ]);
  },
};

const fields = {
  issueTypes: "name isEnabled",
  labels: "name",
  closingIssuesReferences: "number repository{nameWithOwner}",
  closedByPullRequestsReferences: "number state repository{nameWithOwner}",
};
const prFields = `number state isDraft baseRefName baseRefOid headRefOid changedFiles
  headRepository{nameWithOwner} author{__typename login ... on Bot{databaseId} ... on User{databaseId}}`;
const issueFields = "number state issueType{name}";

export function github(repo, api = transport) {
  requireData(
    typeof repo === "string" &&
      /^[\w-]+\/[\w.-]+$/.test(repo) &&
      !repo.endsWith("/..") &&
      !repo.endsWith("/."),
    "invalid-repository",
  );
  const [owner, name] = repo.split("/");
  function read(kind, number, field, cursor) {
    const variables = { owner, name };
    let params = "$owner:String!,$name:String!";
    let selection = kind === "issue" ? issueFields : prFields;
    if (field) {
      variables.cursor = cursor;
      params += ",$cursor:String";
      const filter =
        field === "closedByPullRequestsReferences"
          ? ",includeClosedPrs:false"
          : "";
      selection =
        field +
        "(first:100,after:$cursor" +
        filter +
        "){totalCount pageInfo{hasNextPage endCursor} nodes{" +
        fields[field] +
        "}}";
    }
    if (kind) {
      requireData(Number.isSafeInteger(number) && number > 0, "invalid-number");
      variables.number = number;
      params += ",$number:Int!";
      selection = kind + "(number:$number){" + selection + "}";
    }
    const result = api.query(
      "query(" +
        params +
        "){repository(owner:$owner,name:$name){nameWithOwner owner{__typename} " +
        selection +
        "}}",
      variables,
    );
    requireData(result && !Object.hasOwn(result, "errors"), "graphql-error");
    const repository = result.data?.repository;
    requireData(
      repository?.nameWithOwner === repo &&
        ["User", "Organization"].includes(repository.owner?.__typename),
      "repository-mismatch",
    );
    const entity = kind ? repository[kind] : repository;
    requireData(entity && (field || entity.number === number));
    return {
      ownerType: repository.owner.__typename,
      value: field ? entity[field] : entity,
    };
  }

  function nextCursor(data, count, seen) {
    const info = data.pageInfo;
    requireData(
      typeof info?.hasNextPage === "boolean" && count <= data.totalCount,
    );
    if (!info.hasNextPage) return null;
    const cursor = info.endCursor;
    requireData(
      data.nodes.length &&
        count < data.totalCount &&
        typeof cursor === "string" &&
        cursor &&
        !seen.has(cursor),
      "invalid-cursor",
    );
    seen.add(cursor);
    return cursor;
  }

  function collect(kind, number, field) {
    let cursor = null,
      total,
      ownerType;
    const seen = new Set(),
      nodes = [];
    do {
      const page = read(kind, number, field, cursor);
      const data = page.value;
      requireData(
        data &&
          Number.isSafeInteger(data.totalCount) &&
          data.totalCount >= 0 &&
          Array.isArray(data.nodes),
      );
      total ??= data.totalCount;
      ownerType ??= page.ownerType;
      requireData(
        total === data.totalCount &&
          page.ownerType === ownerType &&
          data.nodes.every(Boolean),
        "inconsistent-page",
      );
      nodes.push(...data.nodes);
      cursor = nextCursor(data, nodes.length, seen);
    } while (cursor !== null);
    requireData(nodes.length === total, "incomplete-page");
    return { nodes, ownerType };
  }

  function labels(kind, number) {
    requireData(kind === "issue" || kind === "pullRequest", "invalid-kind");
    const names = collect(kind, number, "labels").nodes.map(
      (item) => item.name,
    );
    requireData(
      names.every((n) => typeof n === "string" && n.trim()) &&
        new Set(names).size === names.length,
      "invalid-labels",
    );
    return names;
  }
  function files(number, count) {
    requireData(
      Number.isSafeInteger(number) &&
        number > 0 &&
        Number.isSafeInteger(count) &&
        count > 0 &&
        count <= 3000,
      "invalid-file-count",
    );
    const rows = [];
    for (let page = 1; rows.length < count; page++) {
      const batch = api.files(repo, number, page);
      requireData(
        Array.isArray(batch) &&
          batch.length > 0 &&
          batch.length <= 100 &&
          rows.length + batch.length <= count,
        "incomplete-files",
      );
      rows.push(...batch);
    }
    return rows;
  }
  return {
    pull: (number) => read("pullRequest", number).value,
    issue: (number) => read("issue", number).value,
    types: () => collect(null, null, "issueTypes"),
    linked: (number) =>
      collect("pullRequest", number, "closingIssuesReferences").nodes,
    active: (number) =>
      collect("issue", number, "closedByPullRequestsReferences").nodes,
    labels,
    files,
  };
}
