import { ForumArchive, ForumBoardUtilities, ForumSelectionState } from "./widget-utilities";
import type { ForumWidget } from "./widget";
import type { LuminoLayoutWindow } from "../bundle/lumino.d";
import type { GlobalToolbarsWindow } from "../bundle/menu.d";
import type { IMainpanelOptions, WidgetExtensionsWindow } from "../bundle/widget-extensions";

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

const widgetSelf: LuminoLayoutWindow & GlobalToolbarsWindow & WidgetExtensionsWindow = self as unknown as any;

export class ForumSidebarWidget extends widgetSelf.SidebarChangeWidget<ForumWidget, ForumSidebarNode>
{
	private _listEl: HTMLDivElement;
	private _searchInput: HTMLInputElement;
	private _nodes: ForumSidebarNode[] = [];
	private _selectedKey = 'activity:top';
	private _collapsedSections = new Set<string>();
	private _filterQuery = '';

	constructor(title?: string, options?: IMainpanelOptions<ForumWidget, ForumSidebarNode[]>)
	{
		super(ForumSidebarWidget.name, title ?? 'Board Index', options);
		this.addClass('lm-ForumSidebarWidget');
		this.title.iconClass = 'bx bx-list-ul';

		this.node.innerHTML = `
			<div class="fb-sidebar-root">
				<div class="fb-sidebar-header">
					<input class="fb-sidebar-search" type="search" placeholder="Filter sections or boards..." />
				</div>
				<div class="fb-sidebar-tree" role="tree"></div>
			</div>`;

		this._searchInput = this.node.querySelector('.fb-sidebar-search') as HTMLInputElement;
		this._listEl = this.node.querySelector('.fb-sidebar-tree') as HTMLDivElement;

		this._searchInput.addEventListener('input', () =>
		{
			this._filterQuery = this._searchInput.value.trim().toLowerCase();
			this.filterAndRender();
		});
	}

	public setArchive(archive: ForumArchive | undefined): void
	{
		this._nodes = ForumBoardUtilities.buildSidebarNodes(archive);
		this.filterAndRender();
	}

	public setSelection(sectionId?: string, forumId?: string, viewMode?: ForumSelectionState['viewMode']): void
	{
		if(viewMode === 'activity')
		{
			this._selectedKey = 'activity:top';
		} else if(forumId)
		{
			this._selectedKey = `forum:${forumId}`;
		} else if(sectionId)
		{
			this._selectedKey = `section:${sectionId}`;
		}
		this.filterAndRender();
	}

	public filterAndRender(): void
	{
		this._listEl.innerHTML = '';
		const fragment = document.createDocumentFragment();

		if(!this._nodes.length)
		{
			const empty = document.createElement('div');
			empty.className = 'fb-sidebar-empty';
			empty.textContent = 'No forum index loaded';
			fragment.appendChild(empty);
			this._listEl.appendChild(fragment);
			return;
		}

		for(const node of this._nodes)
		{
			if(node.kind === 'activity')
			{
				if(this._matchesFilter(node))
				{
					fragment.appendChild(this._createRow(node, 'activity:top', 0));
				}
				continue;
			}

			const matchingForums = (node.children ?? []).filter(child =>
				this._matchesFilter(child) || this._matchesFilter(node)
			);
			if(this._filterQuery && matchingForums.length === 0 && !this._matchesFilter(node))
			{
				continue;
			}

			const sectionKey = `section:${node.id}`;
			const isCollapsed = !this._filterQuery && this._collapsedSections.has(node.id);
			fragment.appendChild(this._createSectionRow(node, sectionKey, isCollapsed));

			if(!isCollapsed)
			{
				const childrenToRender = this._filterQuery ? matchingForums : (node.children ?? []);
				for(const forumNode of childrenToRender)
				{
					fragment.appendChild(this._createRow(forumNode, `forum:${forumNode.id}`, 1));
				}
			}
		}

		this._listEl.appendChild(fragment);
	}

	private _matchesFilter(node: ForumSidebarNode): boolean
	{
		if(!this._filterQuery) return true;
		const hay = `${node.title} ${node.subtitle ?? ''}`.toLowerCase();
		return hay.includes(this._filterQuery);
	}

	private _createSectionRow(node: ForumSidebarNode, key: string, collapsed: boolean): HTMLDivElement
	{
		const row = document.createElement('div');
		row.className = `fb-tree-row level-0 is-section ${this._selectedKey === key ? 'is-selected' : ''}`;
		row.dataset.key = key;

		const toggle = document.createElement('button');
		toggle.type = 'button';
		toggle.className = 'fb-tree-toggle';
		toggle.innerHTML = `<i class="bx ${collapsed ? 'bx-chevron-right' : 'bx-chevron-down'}"></i>`;
		toggle.addEventListener('click', (e) =>
		{
			e.stopPropagation();
			if(this._collapsedSections.has(node.id))
			{
				this._collapsedSections.delete(node.id);
			} else
			{
				this._collapsedSections.add(node.id);
			}
			this.filterAndRender();
		});

		const label = document.createElement('span');
		label.className = 'fb-tree-label';
		label.textContent = node.title;

		const badge = document.createElement('span');
		badge.className = 'fb-tree-count';
		badge.textContent = String(node.count ?? node.children?.length ?? 0);

		row.append(toggle, label, badge);
		row.addEventListener('click', () =>
		{
			this._selectedKey = key;
			this.filterAndRender();
			this._selectedItem.emit(node);
		});
		return row;
	}

	private _createRow(node: ForumSidebarNode, key: string, level: number): HTMLDivElement
	{
		const row = document.createElement('div');
		row.className = `fb-tree-row level-${level} is-${node.kind} ${this._selectedKey === key ? 'is-selected' : ''}`;
		row.dataset.key = key;

		const icon = document.createElement('i');
		icon.className = `bx ${node.kind === 'activity' ? 'bx-flame' : 'bx-folder-open'}`;

		const label = document.createElement('span');
		label.className = 'fb-tree-label';
		label.textContent = node.title;

		const count = document.createElement('span');
		count.className = 'fb-tree-count';
		count.textContent = node.count !== undefined ? String(node.count) : '';

		row.append(icon, label, count);
		row.addEventListener('click', () =>
		{
			this._selectedKey = key;
			this.filterAndRender();
			this._selectedItem.emit(node);
		});
		return row;
	}
}
