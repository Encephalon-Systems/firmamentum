// @ts-check
// The types the server and the page share. Everything that crosses between
// them is one of these, checked on both sides: the server checks what a
// browser sends, the page checks what the server answers.
//
// Not for editing in a site: a site's own limits go in its site.json, and
// may only be smaller than these.

import {
  record, list_type, string_type, enumeration, Natural, Positive, Boolean, Time,
} from '../firmamentum/index.js';

// ------------------------------------------------------------- accounts

/** A sign-in name: 3 to 20 lower-case letters, digits and underscores. */
export const Name = string_type('Name', { min: 3, max: 20, pattern: /[a-z0-9_]+/ });
/** The name shown to others. */
export const Display = string_type('Display', { min: 1, max: 40 });
/**
 * One as it may be chosen: with something in it to see, and nothing that
 * hides or misleads: no line breaks, no characters that turn text round
 * (bidirectional controls), none that are letters to Unicode but blank to
 * the eye (the Hangul fillers, the empty Braille pattern). The two joiners
 * are let be: some scripts and emoji need them.
 */
export const Chosen_Display = string_type('Chosen_Display', {
  min: 1, max: 40,
  pattern: /(?=[^]*[\p{L}\p{N}\p{P}\p{S}])(?:\u200c|\u200d|(?![\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0\u2800])[^])*/u,
});
export const Password = string_type('Password', { min: 10, max: 200 });

/** Who is signed in. Name and Display are empty when nobody is. */
export const Me = record('Me', {
  Signed_In: Boolean,
  Name: string_type('Me_Name', { max: 20 }),
  Display: string_type('Me_Display', { max: 40 }),
  Admin: Boolean,
});

export const Sign_Up = record('Sign_Up', { Name, Display: Chosen_Display, Password });
export const Sign_In = record('Sign_In', { Name: string_type('Typed_Name', { min: 1, max: 20 }), Password: string_type('Typed_Password', { min: 1, max: 200 }) });
export const New_Password = record('New_Password', { Old: string_type('Old_Password', { min: 1, max: 200 }), New: Password });
export const New_Display = record('New_Display', { Display: Chosen_Display });
export const Confirm = record('Confirm', { Password: string_type('Confirm_Password', { min: 1, max: 200 }) });

/** An admin stops the account NAME, and with Take_Down takes down all it wrote. */
export const Stop_Account = record('Stop_Account', { Name, Take_Down: Boolean });
/** An admin lets NAME back in. */
export const Allow_Account = record('Allow_Account', { Name });

export const Nothing = record('Nothing', {});

/** What every action answers: done, or why not, in words for the visitor. */
export const Outcome = record('Outcome', { Ok: Boolean, Problem: string_type('Problem', { max: 300 }) });

// ------------------------------------------------------------- comments

/** The page a thread of comments belongs to: its own name, as the page gives it. */
export const Thread = string_type('Thread', { min: 1, max: 200, pattern: /[A-Za-z0-9._\/-]+/ });
export const Comment_Text = string_type('Comment_Text', { min: 1, max: 5000 });
export const Comment = record('Comment', {
  Id: Positive,
  Parent: Natural,        //  0 for none
  Author: string_type('Author', { max: 20 }),   //  empty once the account is gone
  Display: string_type('Author_Display', { max: 40 }),
  Text: string_type('Shown_Comment', { max: 5000 }),
  Posted: Time,
  Edited: Boolean,
  Deleted: Boolean,
});
export const Comments = list_type('Comments', Comment, { max: 5000 });
export const New_Comment = record('New_Comment', { Thread, Parent: Natural, Text: Comment_Text });
export const Comment_Edit = record('Comment_Edit', { Id: Positive, Text: Comment_Text });
export const Which = record('Which', { Id: Positive });

// ---------------------------------------------------------------- forum

export const Category_Key = string_type('Category_Key', { min: 1, max: 40, pattern: /[a-z0-9-]+/ });
export const Category = record('Category', {
  Key: Category_Key,
  Title: string_type('Category_Title', { min: 1, max: 80 }),
  About: string_type('Category_About', { max: 300 }),
  Topics: Natural,
});
export const Categories = list_type('Categories', Category, { max: 100 });
export const Topic_Title = string_type('Topic_Title', { min: 1, max: 120 });
export const Forum_Text = string_type('Forum_Text', { min: 1, max: 20000 });
export const Topic = record('Topic', {
  Id: Positive,
  Category: Category_Key,
  Title: Topic_Title,
  Author: string_type('Topic_Author', { max: 20 }),
  Display: string_type('Topic_Display', { max: 40 }),
  Started: Time,
  Last: Time,
  Replies: Natural,
  Locked: Boolean,
});
export const Topics = list_type('Topics', Topic, { max: 50 });
export const Topic_Page = record('Topic_Page', { Category, Topics, Page: Positive, Pages: Positive });
export const Reply = record('Reply', {
  Id: Positive,
  Author: string_type('Reply_Author', { max: 20 }),
  Display: string_type('Reply_Display', { max: 40 }),
  Text: string_type('Shown_Reply', { max: 20000 }),
  Posted: Time,
  Edited: Boolean,
  Deleted: Boolean,
});
export const Replies = list_type('Replies', Reply, { max: 50 });
export const Thread_Page = record('Thread_Page', { Topic, Replies, Page: Positive, Pages: Positive });
export const New_Topic = record('New_Topic', { Category: Category_Key, Title: Topic_Title, Text: Forum_Text });
export const New_Reply = record('New_Reply', { Topic: Positive, Text: Forum_Text });
export const Reply_Edit = record('Reply_Edit', { Id: Positive, Text: Forum_Text });
export const Lock = record('Lock', { Id: Positive, Locked: Boolean });

// --------------------------------------------------------------- social

export const Post_Text = string_type('Post_Text', { min: 1, max: 500 });
export const Post = record('Post', {
  Id: Positive,
  Author: string_type('Post_Author', { max: 20 }),
  Display: string_type('Post_Display', { max: 40 }),
  Text: string_type('Shown_Post', { max: 500 }),
  Posted: Time,
  Likes: Natural,
  Liked: Boolean,         //  by whoever asked
});
export const Posts = list_type('Posts', Post, { max: 50 });
export const Feed = record('Feed', { Posts, More: Boolean });
export const Profile = record('Profile', {
  Name,
  Display,
  About: string_type('About', { max: 300 }),
  Joined: Time,
  Followers: Natural,
  Following: Natural,
  Followed: Boolean,      //  by whoever asked
  Posts,
  More: Boolean,
});
export const New_Post = record('New_Post', { Text: Post_Text });
export const Follow = record('Follow', { Name, On: Boolean });
export const Like = record('Like', { Id: Positive, On: Boolean });
export const New_About = record('New_About', { About: string_type('Typed_About', { max: 300 }) });

// ----------------------------------------------------------------- mail

export const Folder = enumeration('Folder', ['Inbox', 'Sent']);
export const Subject = string_type('Subject', { max: 200 });
export const Mail_Text = string_type('Mail_Text', { min: 1, max: 50000 });
export const Recipients = list_type('Recipients', Name, { max: 20 });
export const Letter_Head = record('Letter_Head', {
  Id: Positive,
  From: string_type('From', { max: 20 }),
  From_Display: string_type('From_Display', { max: 40 }),
  To: Recipients,
  Subject,
  Sent: Time,
  Read: Boolean,
});
export const Letter_Heads = list_type('Letter_Heads', Letter_Head, { max: 100 });
export const Box = record('Box', { Folder, Letters: Letter_Heads, Unread: Natural, Page: Positive, Pages: Positive });
export const Letter = record('Letter', { Head: Letter_Head, Text: string_type('Shown_Mail', { max: 50000 }) });
export const New_Letter = record('New_Letter', { To: Recipients, Subject, Text: Mail_Text });

// ----------------------------------------------------------- the site

export const Feature = enumeration('Feature', ['Comments', 'Forum', 'Social', 'Mail']);
export const Features = list_type('Features', Feature, { max: 4 });
export const Category_Setting = record('Category_Setting', {
  Key: Category_Key,
  Title: string_type('Setting_Title', { min: 1, max: 80 }),
  About: { type: string_type('Setting_About', { max: 300 }), default: '' },
});

/** What the page is told about its site: site.json without what is the server's alone. */
export const Public_Site = record('Public_Site', {
  Title: string_type('Site_Title', { min: 1, max: 80 }),
  Tagline: string_type('Site_Tagline', { max: 200 }),
  Welcome: string_type('Site_Welcome', { max: 2000 }),
  Footer: string_type('Site_Footer', { max: 300 }),
  Features,
  Open_Sign_Up: Boolean,
  Limits: record('Limits', {
    Comment: range_of('Comment_Limit', 5000),
    Post: range_of('Post_Limit', 500),
    Forum: range_of('Forum_Limit', 20000),
    Mail: range_of('Mail_Limit', 50000),
  }),
});

/** A length limit from 1 to MAX. @param {string} name @param {number} max */
function range_of(name, max) {
  return Positive.subtype(name, 1, max);
}
