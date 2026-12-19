
export interface ForumSidebarNode
{
	kind: 'section' | 'forum' | 'activity';
	id: string;
	sectionId: string;
	forumId?: string;
	title: string;
	subtitle?: string;
	count?: number;
	children?: ForumSidebarNode[];
}

export interface ForumPost
{
	id: string;
	author: string;
	authorRole?: string;
	timestamp: string;
	subject?: string;
	body: string;
	editedAt?: string;
	quoteAuthor?: string;
	quoteText?: string;
}

export interface ForumThread
{
	id: string;
	forumId: string;
	sectionId: string;
	title: string;
	author: string;
	createdAt: string;
	replyCount: number;
	viewCount: number;
	sticky?: boolean;
	locked?: boolean;
	announcement?: boolean;
	lastPostAuthor: string;
	lastPostAt: string;
	posts: ForumPost[];
}

export interface ForumBoard
{
	id: string;
	sectionId: string;
	title: string;
	description?: string;
	topicCount: number;
	postCount: number;
	lastPostAuthor?: string;
	lastPostAt?: string;
	lastTopicTitle?: string;
	threads: ForumThread[];
}

export interface ForumSection
{
	id: string;
	title: string;
	description?: string;
	forums: ForumBoard[];
}

export interface ForumArchive
{
	boardName: string;
	exportedAt?: string;
	sourceFormat?: 'phpbb-json' | 'phpbb-xml' | 'phpbb-html';
	sections: ForumSection[];
	topActivity?: ForumTopActivity;
}

export interface ForumActivityItem
{
	id: string;
	kind: 'thread' | 'post' | 'poster';
	label: string;
	subtitle: string;
	count: number;
	timestamp?: string;
	forumId?: string;
	threadId?: string;
}

export interface ForumTopActivity
{
	activeTopics: ForumActivityItem[];
	recentPosts: ForumActivityItem[];
	topPosters: ForumActivityItem[];
}

export interface ForumSelectionState
{
	sectionId?: string;
	forumId?: string;
	threadId?: string;
	viewMode: 'overview' | 'threads' | 'thread' | 'activity';
}

export class ForumBoardUtilities
{
	static buildSidebarNodes(archive?: ForumArchive): ForumSidebarNode[]
	{
		if(!archive) return [];
		const nodes: ForumSidebarNode[] = [
			{
				kind: 'activity',
				id: 'top',
				sectionId: '__activity__',
				title: 'Top Activity',
				subtitle: 'Active threads & contributors',
				count: archive.topActivity?.activeTopics.length
			}
		];

		for(const section of archive.sections)
		{
			const forumNodes: ForumSidebarNode[] = section.forums.map(forum => ({
				kind: 'forum',
				id: forum.id,
				sectionId: section.id,
				forumId: forum.id,
				title: forum.title,
				subtitle: forum.description,
				count: forum.threads.length || forum.topicCount
			}));

			nodes.push({
				kind: 'section',
				id: section.id,
				sectionId: section.id,
				title: section.title,
				subtitle: section.description,
				count: forumNodes.length,
				children: forumNodes
			});
		}

		return nodes;
	}

	static computeTopActivity(archive: ForumArchive): ForumTopActivity
	{
		const threads: ForumThread[] = [];
		const posterCounts = new Map<string, number>();

		for(const section of archive.sections)
		{
			for(const forum of section.forums)
			{
				for(const thread of forum.threads)
				{
					threads.push(thread);
					posterCounts.set(thread.author, (posterCounts.get(thread.author) ?? 0) + 1);
					for(const post of thread.posts)
					{
						posterCounts.set(post.author, (posterCounts.get(post.author) ?? 0) + 1);
					}
				}
			}
		}

		const activeTopics: ForumActivityItem[] = [...threads]
			.sort((a, b) => (b.replyCount + b.viewCount * 0.05) - (a.replyCount + a.viewCount * 0.05))
			.slice(0, 10)
			.map(t => ({
				id: t.id,
				kind: 'thread',
				label: t.title,
				subtitle: `Started by ${t.author}`,
				count: t.replyCount,
				timestamp: t.lastPostAt,
				forumId: t.forumId,
				threadId: t.id
			}));

		const recentPosts: ForumActivityItem[] = [...threads]
			.sort((a, b) => b.lastPostAt.localeCompare(a.lastPostAt))
			.slice(0, 10)
			.map(t => ({
				id: `last-${t.id}`,
				kind: 'post',
				label: t.title,
				subtitle: `Last post by ${t.lastPostAuthor}`,
				count: t.posts.length || 1,
				timestamp: t.lastPostAt,
				forumId: t.forumId,
				threadId: t.id
			}));

		const topPosters: ForumActivityItem[] = Array.from(posterCounts.entries())
			.sort((a, b) => b[1] - a[1])
			.slice(0, 10)
			.map(([author, count], idx) => ({
				id: `poster-${idx}`,
				kind: 'poster',
				label: author,
				subtitle: 'Board contributor',
				count
			}));

		return { activeTopics, recentPosts, topPosters };
	}

	static parseForumExport(fileName: string, content: string): ForumArchive
	{
		const trimmed = content.trim();
		if(trimmed.startsWith('{'))
		{
			const parsed = JSON.parse(trimmed) as Partial<ForumArchive>;
			const archive: ForumArchive = {
				boardName: parsed.boardName ?? fileName,
				exportedAt: parsed.exportedAt,
				sourceFormat: 'phpbb-json',
				sections: parsed.sections ?? [],
				topActivity: parsed.topActivity
			};
			archive.topActivity = archive.topActivity ?? this.computeTopActivity(archive);
			return archive;
		}

		// Fallback for phpBB XML/HTML scrapes or exports
		const parser = new DOMParser();
		const doc = parser.parseFromString(
			trimmed,
			trimmed.includes('<html') || trimmed.includes('<!DOCTYPE') ? 'text/html' : 'application/xml'
		);

		const sections: ForumSection[] = [];
		const categoryEls = Array.from(doc.querySelectorAll('category, .forabg, section[data-section-id]'));

		if(categoryEls.length)
		{
			categoryEls.forEach((catEl, sIdx) =>
			{
				const sectionId = catEl.getAttribute('id') ?? `sec-${sIdx}`;
				const sectionTitle =
					catEl.querySelector('h2, h3, .header dt a, title')?.textContent?.trim() ??
					`Section ${sIdx + 1}`;
				const forums: ForumBoard[] = [];

				catEl.querySelectorAll('forum, .forums li.row, [data-forum-id]').forEach((fEl, fIdx) =>
				{
					const forumId = fEl.getAttribute('data-forum-id') ?? fEl.getAttribute('id') ?? `forum-${sIdx}-${fIdx}`;
					const forumTitle =
						fEl.querySelector('.forumtitle, name, title, a')?.textContent?.trim() ??
						`Forum ${fIdx + 1}`;
					const topicCount = Number(fEl.querySelector('.topics, topics')?.textContent?.replace(/\D/g, '') || 0);
					const postCount = Number(fEl.querySelector('.posts, posts')?.textContent?.replace(/\D/g, '') || 0);

					forums.push({
						id: forumId,
						sectionId,
						title: forumTitle,
						topicCount,
						postCount,
						threads: []
					});
				});

				sections.push({ id: sectionId, title: sectionTitle, forums });
			});
		}

		const archive: ForumArchive = {
			boardName: doc.querySelector('boardName, title')?.textContent?.trim() || fileName,
			sourceFormat: trimmed.includes('<html') ? 'phpbb-html' : 'phpbb-xml',
			sections
		};
		archive.topActivity = this.computeTopActivity(archive);
		return archive;
	}
}
