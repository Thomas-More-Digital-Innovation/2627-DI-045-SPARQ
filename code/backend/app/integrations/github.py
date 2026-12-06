"""GitHub: each user gives a personal access token (or the admin sets a shared one).
Reads repositories, issues and pull requests; writes issues and comments."""

import re

import httpx2 as httpx

from app.integrations import Integration, Tool

API = "https://api.github.com"
REPO = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")  # owner/name: nothing else ends up in a path


def _repo(args: dict) -> str:
    value = str(args.get("repo") or "").strip()
    if not REPO.fullmatch(value) or ".." in value:
        raise ValueError("repo must be owner/name, like octocat/hello-world")
    return value


def _number(args: dict) -> int:
    try:
        return int(args.get("number"))
    except (TypeError, ValueError):
        raise ValueError("number must be the issue or pull request number") from None


async def _call(method: str, path: str, token: str, body: dict | None = None, **params):
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.request(method, f"{API}{path}", json=body, params=params, headers={
            "Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28"})
    if response.status_code == 401:
        raise ValueError("GitHub refused the login (the token may have expired or been removed)")
    if response.status_code in (403, 404):
        raise ValueError("Not found, or the token has no access to it")
    response.raise_for_status()
    return response.json()


def _issue(i: dict) -> dict:
    return {"number": i["number"], "title": i["title"], "state": i["state"], "by": (i.get("user") or {}).get("login"),
            "pull_request": "pull_request" in i, "updated": i.get("updated_at"),
            "repo": i.get("repository_url", "").removeprefix(f"{API}/repos/") or None}


async def list_repos(token, _key, args):
    repos = await _call("GET", "/user/repos", token, sort="updated", per_page=30)
    return [{"repo": r["full_name"], "private": r["private"], "description": r.get("description"),
             "open_issues": r.get("open_issues_count")} for r in repos]


async def list_issues(token, _key, args):
    state = args.get("state") if args.get("state") in ("open", "closed", "all") else "open"
    issues = await _call("GET", f"/repos/{_repo(args)}/issues", token, state=state, per_page=30)
    return [_issue(i) for i in issues]


async def search_issues(token, _key, args):
    found = await _call("GET", "/search/issues", token, q=str(args.get("query") or "")[:256], per_page=20)
    return [_issue(i) for i in found.get("items", [])]


async def get_issue(token, _key, args):
    repo, number = _repo(args), _number(args)
    issue = await _call("GET", f"/repos/{repo}/issues/{number}", token)
    comments = await _call("GET", f"/repos/{repo}/issues/{number}/comments", token, per_page=10)
    return {**_issue(issue), "body": (issue.get("body") or "")[:3000],
            "comments": [{"by": c["user"]["login"], "text": (c.get("body") or "")[:500]} for c in comments]}


async def create_issue(token, _key, args):
    body = {"title": str(args.get("title") or "")[:256], "body": str(args.get("body") or "")[:10000]}
    issue = await _call("POST", f"/repos/{_repo(args)}/issues", token, body)
    return {"created": issue["number"], "url": issue["html_url"]}


async def add_comment(token, _key, args):
    await _call("POST", f"/repos/{_repo(args)}/issues/{_number(args)}/comments", token,
                {"body": str(args.get("text") or "")[:10000]})
    return {"commented": True}


def _s(description: str) -> dict:
    return {"type": "string", "description": description}


REPO_ARG = _s("owner/name, like octocat/hello-world (from list_repos).")
NUMBER_ARG = {"type": "integer", "description": "The issue or pull request number."}

INTEGRATION = Integration(
    label="GitHub",
    can_write=True,
    token_url="https://github.com/settings/personal-access-tokens/new",
    category="dev",
    icon="code",
    texts={
        "en": {
            "description": "Repositories, issues and pull requests: read, open issues and comment.",
            "how_to": "Create a fine-grained personal access token with access to your repositories "
                      "(Issues: read and write) and paste it here.",
            "placeholder": "github_pat_…",
        },
        "nl": {
            "description": "Repositories, issues en pull requests: lezen, issues openen en reageren.",
            "how_to": "Maak een fine-grained personal access token met toegang tot je repositories "
                      "(Issues: lezen en schrijven) en plak het hier.",
        },
    },
    tools=[
        Tool("list_repos", "The user's GitHub repositories, most recently updated first.", {}, [], True, list_repos),
        Tool("list_issues", "Issues and pull requests of a repository.",
             {"repo": REPO_ARG, "state": _s("open (default), closed or all.")}, ["repo"], True, list_issues),
        Tool("search_issues", "Search GitHub issues and pull requests (GitHub search syntax, like "
             "'is:open assignee:@me' or 'repo:owner/name bug').",
             {"query": _s("The search.")}, ["query"], True, search_issues),
        Tool("get_issue", "One issue or pull request, with its text and latest comments.",
             {"repo": REPO_ARG, "number": NUMBER_ARG}, ["repo", "number"], True, get_issue),
        Tool("create_issue", "Open a new issue in a repository.",
             {"repo": REPO_ARG, "title": _s("Title."), "body": _s("Optional description.")},
             ["repo", "title"], False, create_issue),
        Tool("add_comment", "Comment on an issue or pull request.",
             {"repo": REPO_ARG, "number": NUMBER_ARG, "text": _s("The comment.")},
             ["repo", "number", "text"], False, add_comment),
    ],
)
