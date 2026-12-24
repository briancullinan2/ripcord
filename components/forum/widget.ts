import type { IMainpanelOptions, WidgetExtensionsWindow } from '../bundle/widget-extensions';
import type { GlobalToolbarsWindow } from '../bundle/menu.d';
import type { LuminoLayoutWindow } from '../bundle/lumino.d';
import
{
	ForumActivityItem, ForumArchive, ForumBoard, ForumBoardUtilities,
	ForumSection, ForumSelectionState, ForumSidebarNode, ForumThread, ForumTopActivity
} from './widget-utilities';
import { ForumSidebarWidget } from './widget-sidebar';
import { Message } from '@lumino/messaging';
import { VirtualRendererManager } from '../ripper/widget-virtual';
import type { WebSocketMonitor } from '../proxy/websocket';

const widgetSelf: LuminoLayoutWindow & GlobalToolbarsWindow & WidgetExtensionsWindow & {
	VirtualRendererManager: typeof VirtualRendererManager;
	WebSocketMonitor: typeof WebSocketMonitor,
} = self as unknown as any;


export class ForumWidget extends widgetSelf.WithChangingWidget<ForumWidget, ForumSidebarNode>
{
	private _archive?: ForumArchive;
	private _selection: ForumSelectionState = { viewMode: 'overview' };
	private _threadFilter = '';

	static EMPTY_TEXT = `
		<div class="fb-dropzone-overlay">
			<i class="bx bx-file-find"></i>
			<p>Drop phpBB Archive</p>
		</div>
		<div class="fb-main-scroll">
			<div class="fb-welcome-state">
				<i class="bx bx-conversation"></i>
				<p>No forum dump loaded. Drop a phpBB export to browse sections, threads, and top activity.</p>
				<div class="fb-meta-row">Drop a <code>.json</code>, <code>.xml</code>, or <code>.html</code> phpBB archive here</div>
			</div>
		</div>`;

	private initialize?: Promise<void> | undefined;
	private canvasSent: boolean = false;
	private offscreenCanvas?: HTMLCanvasElement;

	constructor(title?: string, options?: IMainpanelOptions<ForumWidget, ForumSidebarNode[]>)
	{
		super(title ?? 'phpBB Viewer', options);
		this.addClass('lm-PhpbbForumWidget');
		this.title.iconClass = 'bx bx-conversation';
		this.title.closable = true;

		const sidebar = new ForumSidebarWidget;
		this._sidebarWidget = sidebar as unknown as typeof this._sidebarWidget;

		this.filterAndRender();
		if(!widgetSelf.WebSocketMonitor)
		{
			this.initialize = widgetSelf.preloadDependencies?.([
				'/components/ripper/widget-virtual.ts',
				'/components/proxy/websocket.ts',
			])
				.then(() =>
					widgetSelf.WebSocketMonitor.initQ3Socks5Networking()
				);
		}
		else
		{
			widgetSelf.WebSocketMonitor.initQ3Socks5Networking();
		}
	}

	public dropFiles(files: FileList): void
	{
		for(const file of files)
		{
			const reader = new FileReader();
			reader.onload = (event: ProgressEvent<FileReader>) =>
			{
				const content = event.target?.result as string;
				if(content)
				{
					this.loadArchive(file.name, content);
				}
			};
			reader.readAsText(file);
		}
	}

	public loadArchive(fileName: string, content: string): void
	{
		this._archive = ForumBoardUtilities.parseForumExport(fileName, content);
		const firstSection = this._archive.sections[0];
		const firstForum = firstSection?.forums[0];
		this._selection = {
			sectionId: firstSection?.id,
			forumId: firstForum?.id,
			viewMode: this._archive.topActivity ? 'overview' : 'threads'
		};
		this._syncSidebar();
		this.filterAndRender();
	}

	public selectSidebarNode(node: ForumSidebarNode): void
	{
		if(node.kind === 'activity')
		{
			this._selection = { viewMode: 'activity' };
		} else if(node.kind === 'section')
		{
			this._selection = { sectionId: node.id, viewMode: 'overview' };
		} else if(node.kind === 'forum')
		{
			this._selection = {
				sectionId: node.sectionId,
				forumId: node.id,
				viewMode: 'threads'
			};
		}
		this._syncSidebar();
		this.filterAndRender();
	}

	static openFileInNewTab(fileId: string, fileName: string, fileContent: string | ArrayBuffer | Uint8Array): void
	{
		for(const w of Array.from(widgetSelf.mainDock?.widgets() ?? []))
		{
			if(w.constructor.name === 'ForumPostsWidget')
			{
				const text = typeof fileContent === 'string'
					? fileContent
					: new TextDecoder().decode(fileContent);
				(w as ForumWidget).loadArchive(fileName, text);
				break;
			}
		}
	}

	private addrInput!: HTMLInputElement;
	private userInput!: HTMLInputElement;
	private passInput!: HTMLInputElement;
	private favStarBtn!: HTMLButtonElement;
	private START_URI = 'https://www.urbanterror.info/forums/';

	protected buildTopBar()
	{
		const topBar = document.createElement('div');
		topBar.className = 'sc-top-toolbar';

		const goBtn = document.createElement('button');
		goBtn.className = 'sc-btn';
		goBtn.innerHTML = `Go <i class='bx bx-arrow-right'></i>`;
		goBtn.addEventListener('click', () => this.navigate());

		this.addrInput = document.createElement('input');
		this.addrInput.type = 'text';
		this.addrInput.value =
			this.addrInput.placeholder = this.START_URI;
		this.addrInput.style.flex = '3';
		this.addrInput.addEventListener('keydown', (e) =>
		{
			if(e.key === 'Enter') this.navigate();
		});

		this.userInput = document.createElement('input');
		this.userInput.type = 'text';
		this.userInput.placeholder = 'Auth User';
		this.userInput.style.flex = '1';

		this.passInput = document.createElement('input');
		this.passInput.type = 'password';
		this.passInput.placeholder = 'Auth Pass';
		this.passInput.style.flex = '1';

		this.favStarBtn = document.createElement('button');
		this.favStarBtn.className = 'sc-btn';
		this.favStarBtn.innerHTML = `<i class='bx bx-star'></i>`;
		this.favStarBtn.addEventListener('click', () => this.toggleCurrentFavorite());

		topBar.appendChild(this.addrInput);
		topBar.appendChild(this.userInput);
		topBar.appendChild(this.passInput);
		topBar.appendChild(goBtn);
		topBar.appendChild(this.favStarBtn);
		this.node.appendChild(topBar);
	}


	private toggleCurrentFavorite(): void
	{
		const addr = this.addrInput.value;
		// if(!addr || !this.mastersSidebar) return;

		// const existingIdx = this.mastersSidebar.favorites.findIndex(f => f.address === addr);
		// if(existingIdx >= 0)
		// {
		// 	this.mastersSidebar.favorites.splice(existingIdx, 1);
		// } else
		// {
		// 	this.mastersSidebar.addFavoriteByAddress(addr);
		// }
		this.updateStarIcon();
	}

	private updateStarIcon(): void
	{
		// if(!this.mastersSidebar) return;
		// const isFav = this.mastersSidebar.favorites.some(f => f.address === this.addrInput.value);
		// this.favStarBtn.innerHTML = isFav ? `<i class='bx bxs-star' style='color:#fbc02d;'></i>` : `<i class='bx bx-star'></i>`;
	}

	private static LOADING_DOCUMENT = '<html><body style="background:#1e1e1e;color:#888;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">Loading ${url}...</body></html>';

	protected async navigate()
	{
		const url = this.addrInput.value.trim();
		if(!url) return;

		const user = this.userInput.value;
		const pass = this.passInput.value;

		if(this.offscreenCanvas)
		{
			this.canvasSent = true;
		}
		const html = await widgetSelf.VirtualRendererManager.init({
			html: ForumWidget.LOADING_DOCUMENT.replace('${url}', this.addrInput.value),
			targetUrl: this.addrInput.value,
			canvasEl: !this.canvasSent ? this.offscreenCanvas : undefined,
			height: this.node?.clientHeight,
			width: this.node?.clientWidth,
		});
		if(typeof html === 'string')
		{
			let mainHtml = this.node.querySelector('.fb-main-html');
			if(!mainHtml)
			{
				mainHtml = document.createElement('div');
				mainHtml.classList.add('fb-main-html');
				const container = this.node.querySelector('.fb-main-scroll')
					?? this.node.querySelector('.fb-content-wrapper')
					?? this.node;
				container?.appendChild(mainHtml);
			}
			mainHtml.innerHTML = html;
		}
	}

	protected override async onAfterAttach(msg: Message): Promise<void>
	{
		super.onAfterAttach(msg);
		if(this.initialize)
		{
			await this.initialize;
		}
		requestAnimationFrame(() =>
		{
			this.navigate();
		});
	}

	protected override onAfterShow(msg: Message): void
	{
		super.onAfterShow(msg);
		requestAnimationFrame(() =>
		{
			this.navigate();
		});
	}

	protected filterAndRender(): void
	{
		this.buildTopBar();

		if(!this._archive)
		{
			const emptyBox = document.createElement('div');
			emptyBox.classList.add('fb-content-wrapper');
			emptyBox.innerHTML = ForumWidget.EMPTY_TEXT;
			this.node.appendChild(emptyBox);
			const scrollEl = this.node.querySelector('.fb-main-scroll') as HTMLDivElement;
			this.offscreenCanvas = document.createElement('canvas');
			this.offscreenCanvas.className = 'sc-preview-canvas';
			scrollEl.appendChild(this.offscreenCanvas);
			return;
		}

		if(!this.node.querySelector('.fb-main-scroll'))
		{
			const mainScroll = document.createElement('div');
			mainScroll.classList.add('fb-content-wrapper');
			mainScroll.innerHTML = `
				<div class="fb-dropzone-overlay">
					<i class="bx bx-file-find"></i>
					<p>Drop phpBB Archive</p>
				</div>
				<div class="fb-main-scroll"></div>`;
			this.node.appendChild(mainScroll);
		}

		const scrollEl = this.node.querySelector('.fb-main-scroll') as HTMLDivElement;
		const topActivity = this._archive.topActivity ?? ForumBoardUtilities.computeTopActivity(this._archive);

		const sectionsHtml = this._renderSectionsAndActivity(topActivity);
		const bodyHtml = this._renderActivePane(topActivity);

		scrollEl.innerHTML = `
			<div class="fb-board-header">
				<div>
					<h2 class="fb-board-title">${this._escapeHtml(this._archive.boardName)}</h2>
					<div class="fb-board-meta">
						<span>${this._archive.sections.length} sections</span> &bull;
						<span>${this._countForums(this._archive)} boards</span> &bull;
						<span>${this._countThreads(this._archive)} threads</span>
					</div>
				</div>
				<div class="fb-view-tabs">
					<button type="button" data-mode="overview" class="${this._selection.viewMode === 'overview' ? 'is-active' : ''}">Board Index</button>
					<button type="button" data-mode="threads" class="${this._selection.viewMode === 'threads' ? 'is-active' : ''}">Threads</button>
					<button type="button" data-mode="activity" class="${this._selection.viewMode === 'activity' ? 'is-active' : ''}">Top Activity</button>
				</div>
			</div>
			${sectionsHtml}
			<div class="fb-active-pane">${bodyHtml}</div>`;

		this._bindEvents(scrollEl);
	}

	private _syncSidebar(): void
	{
		const sidebar = this._sidebarWidget as unknown as ForumSidebarWidget | undefined;
		if(!sidebar) return;
		sidebar.setArchive(this._archive);
		sidebar.setSelection(this._selection.sectionId, this._selection.forumId, this._selection.viewMode);
	}

	private _renderSectionsAndActivity(topActivity: ForumTopActivity): string
	{
		const hotTopics = topActivity.activeTopics.slice(0, 5);
		const topPosters = topActivity.topPosters.slice(0, 5);

		return `
			<section class="fb-activity-strip">
				<div class="fb-activity-card">
					<div class="fb-card-header"><i class="bx bx-trending-up"></i> Active Threads</div>
					<ul class="fb-activity-list">
						${hotTopics.map(item => `
							<li data-thread-id="${this._escapeHtml(item.threadId ?? '')}" data-forum-id="${this._escapeHtml(item.forumId ?? '')}">
								<span class="fb-item-title">${this._escapeHtml(item.label)}</span>
								<span class="fb-item-metric">${item.count} replies</span>
							</li>
						`).join('') || '<li class="fb-empty-item">No thread metrics</li>'}
					</ul>
				</div>
				<div class="fb-activity-card">
					<div class="fb-card-header"><i class="bx bx-user-check"></i> Top Posters</div>
					<ul class="fb-activity-list">
						${topPosters.map(item => `
							<li>
								<span class="fb-item-title">${this._escapeHtml(item.label)}</span>
								<span class="fb-item-metric">${item.count} posts</span>
							</li>
						`).join('') || '<li class="fb-empty-item">No poster metrics</li>'}
					</ul>
				</div>
			</section>`;
	}

	private _renderActivePane(topActivity: ForumTopActivity): string
	{
		if(!this._archive) return '';

		if(this._selection.viewMode === 'activity')
		{
			return this._renderFullActivityView(topActivity);
		}

		if(this._selection.viewMode === 'thread' && this._selection.threadId)
		{
			const resolved = this._findThread(this._selection.threadId);
			if(resolved)
			{
				return this._renderThreadPosts(resolved.section, resolved.forum, resolved.thread);
			}
		}

		const targetForum = this._findForum(this._selection.sectionId, this._selection.forumId);
		if(targetForum)
		{
			return this._renderForumThreads(targetForum.section, targetForum.forum);
		}

		return this._renderBoardIndex();
	}

	private _renderBoardIndex(): string
	{
		if(!this._archive) return '';
		return this._archive.sections.map(section => `
			<div class="fb-section-block">
				<div class="fb-section-bar">
					<h3>${this._escapeHtml(section.title)}</h3>
					${section.description ? `<p>${this._escapeHtml(section.description)}</p>` : ''}
				</div>
				<div class="fb-forum-table">
					${section.forums.map(forum => `
						<div class="fb-forum-row" data-section-id="${this._escapeHtml(section.id)}" data-forum-id="${this._escapeHtml(forum.id)}">
							<div class="fb-forum-main">
								<div class="fb-forum-title">${this._escapeHtml(forum.title)}</div>
								${forum.description ? `<div class="fb-forum-desc">${this._escapeHtml(forum.description)}</div>` : ''}
							</div>
							<div class="fb-forum-stats">
								<span><strong>${forum.topicCount}</strong> topics</span>
								<span><strong>${forum.postCount}</strong> posts</span>
							</div>
							<div class="fb-forum-last">
								<div>${this._escapeHtml(forum.lastTopicTitle ?? forum.threads[0]?.title ?? '—')}</div>
								<small>${this._escapeHtml(forum.lastPostAuthor ?? '')} ${forum.lastPostAt ? `&bull; ${this._escapeHtml(forum.lastPostAt)}` : ''}</small>
							</div>
						</div>
					`).join('')}
				</div>
			</div>
		`).join('');
	}

	private _renderForumThreads(section: ForumSection, forum: ForumBoard): string
	{
		const q = this._threadFilter.trim().toLowerCase();
		const threads = forum.threads.filter(t =>
			!q || t.title.toLowerCase().includes(q) || t.author.toLowerCase().includes(q)
		);

		return `
			<div class="fb-breadcrumb">
				<button type="button" data-action="board-index">${this._escapeHtml(section.title)}</button>
				<span>/</span>
				<strong>${this._escapeHtml(forum.title)}</strong>
			</div>
			<div class="fb-toolbar">
				<input class="fb-thread-search" type="search" value="${this._escapeHtml(this._threadFilter)}" placeholder="Filter threads in ${this._escapeHtml(forum.title)}..." />
				<span class="fb-count-pill">${threads.length} threads</span>
			</div>
			<div class="fb-thread-list">
				${threads.map(thread => `
					<div class="fb-thread-row ${thread.sticky ? 'is-sticky' : ''} ${thread.locked ? 'is-locked' : ''}" data-thread-id="${this._escapeHtml(thread.id)}">
						<div class="fb-thread-main">
							<div class="fb-thread-title">
								${thread.announcement ? '<span class="fb-tag">Announcement</span>' : ''}
								${thread.sticky ? '<span class="fb-tag">Sticky</span>' : ''}
								${thread.locked ? '<i class="bx bx-lock-alt"></i>' : ''}
								${this._escapeHtml(thread.title)}
							</div>
							<div class="fb-thread-meta">by <strong>${this._escapeHtml(thread.author)}</strong> &bull; ${this._escapeHtml(thread.createdAt)}</div>
						</div>
						<div class="fb-thread-metrics">
							<span><strong>${thread.replyCount}</strong> replies</span>
							<span><strong>${thread.viewCount}</strong> views</span>
						</div>
						<div class="fb-thread-last">
							<div>${this._escapeHtml(thread.lastPostAuthor)}</div>
							<small>${this._escapeHtml(thread.lastPostAt)}</small>
						</div>
					</div>
				`).join('') || '<div class="fb-empty-state">No threads match the current filter.</div>'}
			</div>`;
	}

	private _renderThreadPosts(section: ForumSection, forum: ForumBoard, thread: ForumThread): string
	{
		return `
			<div class="fb-breadcrumb">
				<button type="button" data-action="board-index">${this._escapeHtml(section.title)}</button>
				<span>/</span>
				<button type="button" data-forum-id="${this._escapeHtml(forum.id)}">${this._escapeHtml(forum.title)}</button>
				<span>/</span>
				<strong>${this._escapeHtml(thread.title)}</strong>
			</div>
			<div class="fb-post-stack">
				${thread.posts.map((post, idx) => `
					<article class="fb-post-card">
						<aside class="fb-post-author">
							<div class="fb-author-name">${this._escapeHtml(post.author)}</div>
							${post.authorRole ? `<div class="fb-author-role">${this._escapeHtml(post.authorRole)}</div>` : ''}
							<div class="fb-post-index">#${idx + 1}</div>
						</aside>
						<div class="fb-post-body">
							<div class="fb-post-header">
								<span>${this._escapeHtml(post.subject ?? thread.title)}</span>
								<time>${this._escapeHtml(post.timestamp)}</time>
							</div>
							${post.quoteText ? `
								<blockquote class="fb-quote">
									<cite>${this._escapeHtml(post.quoteAuthor ?? 'Quote')}</cite>
									<p>${this._escapeHtml(post.quoteText)}</p>
								</blockquote>` : ''}
							<div class="fb-post-text">${this._escapeHtml(post.body)}</div>
							${post.editedAt ? `<div class="fb-post-edited">Last edited: ${this._escapeHtml(post.editedAt)}</div>` : ''}
						</div>
					</article>
				`).join('')}
			</div>`;
	}

	private _renderFullActivityView(topActivity: ForumTopActivity): string
	{
		const renderList = (title: string, items: ForumActivityItem[], suffix: string) => `
			<div class="fb-activity-panel">
				<h3>${title}</h3>
				<ul>
					${items.map(item => `
						<li data-thread-id="${this._escapeHtml(item.threadId ?? '')}" data-forum-id="${this._escapeHtml(item.forumId ?? '')}">
							<div>
								<strong>${this._escapeHtml(item.label)}</strong>
								<small>${this._escapeHtml(item.subtitle)}</small>
							</div>
							<span class="fb-item-metric">${item.count} ${suffix}</span>
						</li>
					`).join('')}
				</ul>
			</div>`;

		return `
			<div class="fb-activity-grid">
				${renderList('Most Active Threads', topActivity.activeTopics, 'replies')}
				${renderList('Recent Posts', topActivity.recentPosts, 'posts')}
				${renderList('Top Contributors', topActivity.topPosters, 'posts')}
			</div>`;
	}

	private _bindEvents(root: HTMLElement): void
	{
		root.querySelectorAll<HTMLButtonElement>('.fb-view-tabs button').forEach(btn =>
		{
			btn.addEventListener('click', () =>
			{
				const mode = btn.dataset.mode as ForumSelectionState['viewMode'];
				this._selection.viewMode = mode;
				this._syncSidebar();
				this.filterAndRender();
			});
		});

		root.querySelector<HTMLButtonElement>('[data-action="board-index"]')?.addEventListener('click', () =>
		{
			this._selection = { sectionId: this._selection.sectionId, viewMode: 'overview' };
			this._syncSidebar();
			this.filterAndRender();
		});

		root.querySelector<HTMLInputElement>('.fb-thread-search')?.addEventListener('input', (e) =>
		{
			this._threadFilter = (e.target as HTMLInputElement).value;
			this.filterAndRender();
		});

		root.querySelectorAll<HTMLElement>('.fb-forum-row, [data-forum-id]').forEach(el =>
		{
			if(el.dataset.threadId) return;
			const forumId = el.dataset.forumId;
			if(!forumId) return;
			el.addEventListener('click', () =>
			{
				const resolved = this._findForum(el.dataset.sectionId, forumId);
				if(resolved)
				{
					this._selection = {
						sectionId: resolved.section.id,
						forumId: resolved.forum.id,
						viewMode: 'threads'
					};
					this._syncSidebar();
					this.filterAndRender();
				}
			});
		});

		root.querySelectorAll<HTMLElement>('[data-thread-id]').forEach(el =>
		{
			const threadId = el.dataset.threadId;
			if(!threadId) return;
			el.addEventListener('click', (e) =>
			{
				e.stopPropagation();
				const resolved = this._findThread(threadId);
				if(resolved)
				{
					this._selection = {
						sectionId: resolved.section.id,
						forumId: resolved.forum.id,
						threadId: resolved.thread.id,
						viewMode: 'thread'
					};
					this._syncSidebar();
					this.filterAndRender();
				}
			});
		});
	}

	private _findForum(sectionId?: string, forumId?: string): { section: ForumSection; forum: ForumBoard; } | undefined
	{
		if(!this._archive) return undefined;
		for(const section of this._archive.sections)
		{
			if(sectionId && section.id !== sectionId) continue;
			for(const forum of section.forums)
			{
				if(!forumId || forum.id === forumId)
				{
					return { section, forum };
				}
			}
		}
		return undefined;
	}

	private _findThread(threadId: string): { section: ForumSection; forum: ForumBoard; thread: ForumThread; } | undefined
	{
		if(!this._archive) return undefined;
		for(const section of this._archive.sections)
		{
			for(const forum of section.forums)
			{
				const thread = forum.threads.find(t => t.id === threadId);
				if(thread)
				{
					return { section, forum, thread };
				}
			}
		}
		return undefined;
	}

	private _countForums(archive: ForumArchive): number
	{
		return archive.sections.reduce((acc, s) => acc + s.forums.length, 0);
	}

	private _countThreads(archive: ForumArchive): number
	{
		return archive.sections.reduce(
			(acc, s) => acc + s.forums.reduce((fAcc, f) => fAcc + f.threads.length, 0),
			0
		);
	}

	private _escapeHtml(str: string): string
	{
		return str
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#039;');
	}
}
